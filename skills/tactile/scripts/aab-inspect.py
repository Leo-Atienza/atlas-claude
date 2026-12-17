#!/usr/bin/env python3
"""Check an Android release bundle (.aab) or APK before upload; never signs or uploads.

  python aab-inspect.py app-release.aab
  python aab-inspect.py app-release.apk --output report.json

Checks:
  - 16 KB pages: every arm64-v8a / x86_64 .so is ELF64 with LOAD segments aligned to >= 16 KB,
    file and virtual offsets agreeing at 16 KB, and no GNU_RELRO rounding over writable data.
    Google Play requires 16 KB page support for apps targeting Android 15+ (see the vault's
    app-dev/stack.md for the dates).
  - Leaked secrets: no credential-shaped file (.env*, *.jks / keystore / p12 / p8,
    service-account*.json) and no high-confidence key pattern in any entry. Matched bytes
    are never printed.
  - Safe archive: no duplicate entries, no absolute, backslash or '..' paths.

Copied from Chuloo/mural scripts/check_android_release.py @ 607c3bbc28f2 (MIT, Copyright (c)
2026 Hackmamba; see ../NOTICE.md): PAGE_SIZE, SECRET_PATTERNS, CREDENTIAL_FILE, require,
elf_info, dex_lambda_name_spans and check_embedded_secrets are verbatim. Added for ATLAS v10.22
(harvest finding 46): APK support (lib/<abi>/), this command line and the JSON report shape.
Standard library only. Exit 0 = pass, 1 = a check failed, 2 = usage error.
"""
from __future__ import annotations

import argparse
import json
from pathlib import Path, PurePosixPath
import re
import struct
import sys
import zipfile

PAGE_SIZE = 16384
SECRET_PATTERNS = {
    "OpenAI secret key": re.compile(rb"sk-(?:proj-|svcacct-)?[A-Za-z0-9_-]{20,}"),
    "Stripe secret or restricted key": re.compile(rb"(?:sk|rk)_(?:live|test)_[A-Za-z0-9]{20,}"),
    "Google OAuth client secret": re.compile(rb"GOCSPX-[A-Za-z0-9_-]{20,}"),
    "GitHub token": re.compile(rb"(?:gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{40,})"),
    "private key material": re.compile(rb"-----BEGIN (?:RSA |EC |OPENSSH |ENCRYPTED )?PRIVATE KEY-----[\r\n]+[A-Za-z0-9+/=\r\n]{80,}"),
}
CREDENTIAL_FILE = re.compile(r"(?:^|/)(?:\.env(?:\.[^/]*)?|[^/]+\.(?:jks|keystore|p12|p8)|service-account(?:-[^/]*)?\.json)$", re.I)


class InvalidRelease(ValueError):
    pass

def require(condition: bool, message: str) -> None:
    if not condition:
        raise InvalidRelease(message)

def elf_info(header: bytes, file_size: int, expected_machine: int) -> dict:
    """Inspect ELF64 program headers, including LOAD and GNU_RELRO boundaries."""
    require(len(header) >= 64 and header[:4] == b"\x7fELF", "Native library is not ELF")
    require(header[4] == 2 and header[5] == 1 and header[6] == 1, "Expected little-endian ELF64")
    fields = struct.unpack_from("<HHIQQQIHHHHHH", header, 16)
    elf_type, machine, version, _, phoff, _, _, ehsize, phentsize, phnum, *_ = fields
    require(elf_type == 3 and machine == expected_machine and version == 1 and ehsize == 64,
            "Unexpected ELF identity or ABI")
    require(phnum > 0 and phnum < 1024 and phentsize == 56, "Invalid ELF program headers")
    require(phoff >= 64 and phoff + phnum * phentsize <= len(header), "ELF program headers exceed inspected prefix")
    loads, relro = [], []
    for index in range(phnum):
        kind, flags, offset, address, _, filesz, memsz, alignment = struct.unpack_from("<IIQQQQQQ", header, phoff + index * phentsize)
        require(offset + filesz <= file_size, "ELF segment extends beyond library")
        if kind == 1:
            require(memsz >= filesz, "ELF LOAD memory size is smaller than file size")
            require(alignment >= PAGE_SIZE and alignment & (alignment - 1) == 0, "ELF LOAD alignment is below 16 KB")
            require(offset % PAGE_SIZE == address % PAGE_SIZE, "ELF LOAD file/virtual offsets disagree at 16 KB")
            loads.append({"offset": offset, "virtualAddress": address, "memorySize": memsz, "flags": flags, "alignment": alignment})
        if kind == 0x6474E552:
            relro.append({"virtualAddress": address, "memorySize": memsz, "endAligned16KB": (address + memsz) % PAGE_SIZE == 0})
    require(bool(loads), "ELF has no LOAD segments")
    # Bionic protects every whole page touched by RELRO. An unaligned end is a
    # review signal, not proof of a crash: padding/gaps can contain no writable
    # data. Reject only a rounded protection range that overlaps a writable LOAD
    # outside all declared RELRO regions. Runtime testing remains mandatory.
    coverage = sorted((segment["virtualAddress"], segment["virtualAddress"] + segment["memorySize"]) for segment in relro)
    for segment in relro:
        protected_start = segment["virtualAddress"] // PAGE_SIZE * PAGE_SIZE
        protected_end = ((segment["virtualAddress"] + segment["memorySize"] + PAGE_SIZE - 1) // PAGE_SIZE) * PAGE_SIZE
        for load in loads:
            if load["flags"] & 2 == 0:
                continue
            cursor = max(protected_start, load["virtualAddress"])
            end = min(protected_end, load["virtualAddress"] + load["memorySize"])
            if cursor >= end:
                continue
            for covered_start, covered_end in coverage:
                if covered_start > cursor or cursor >= end:
                    break
                if covered_end > cursor:
                    cursor = min(covered_end, end)
            require(cursor >= end, "ELF GNU_RELRO rounding overlaps writable LOAD data outside RELRO")
    warnings = ["GNU_RELRO end is not 16 KB aligned; no writable LOAD overlap found. Verify in a 16 KB runtime."] if any(
        not segment["endAligned16KB"] for segment in relro) else []
    return {"machine": machine, "loadSegments": loads, "relroSegments": relro, "warnings": warnings}

def dex_lambda_name_spans(data: bytes) -> list[tuple[int, int]]:
    """Recognize D8/R8 method names through DEX tables, never arbitrary text.

    The compiler's 27-character base64url suffix can incidentally contain sk-.
    https://source.android.com/docs/core/runtime/dex-format#method-id-item
    Unknown or malformed formats receive no exception from the secret scan.
    """
    if len(data) < 112 or data[:8] not in (b"dex\n035\0", b"dex\n036\0", b"dex\n037\0",
                                         b"dex\n038\0", b"dex\n039\0", b"dex\n040\0"):
        return []
    file_size, header_size, endian = struct.unpack_from("<III", data, 32)
    if file_size != len(data) or header_size != 112 or endian != 0x12345678:
        return []
    strings, strings_offset = struct.unpack_from("<II", data, 56)
    methods, methods_offset = struct.unpack_from("<II", data, 88)
    if (not strings or not methods or strings_offset < 112 or methods_offset < 112 or
            strings_offset + strings * 4 > len(data) or methods_offset + methods * 8 > len(data)):
        return []
    spans = set()
    for index in range(methods):
        name_index = struct.unpack_from("<I", data, methods_offset + index * 8 + 4)[0]
        if name_index >= strings:
            return []
        offset = struct.unpack_from("<I", data, strings_offset + name_index * 4)[0]
        # ASCII name: its UTF-16 count is exactly 38 and fits one ULEB128 byte.
        if offset + 40 > len(data) or data[offset] != 38 or data[offset + 39] != 0:
            continue
        name = data[offset + 1:offset + 39]
        if re.fullmatch(rb"\$r8\$lambda\$[A-Za-z0-9_-]{27}", name):
            spans.add((offset + 1, offset + 39))
    return sorted(spans)

def check_embedded_secrets(bundle: zipfile.ZipFile) -> dict:
    """Bounded pattern scan. Never include matched credential bytes in errors or evidence."""
    scanned = 0
    compiler_name_matches = set()
    for info in bundle.infolist():
        if info.is_dir():
            continue
        require(not CREDENTIAL_FILE.search(info.filename), f"Credential-shaped file packaged in AAB: {info.filename}")
        require(info.file_size <= 256 * 1024 * 1024, "AAB entry exceeds secret-inspection limit")
        method_names = None
        with bundle.open(info) as source:
            overlap = b""
            position = 0
            while chunk := source.read(1024 * 1024):
                data = overlap + chunk
                for kind, pattern in SECRET_PATTERNS.items():
                    for match in pattern.finditer(data):
                        start = position - len(overlap) + match.start()
                        end = position - len(overlap) + match.end()
                        if kind == "OpenAI secret key" and info.filename.endswith(".dex"):
                            if method_names is None:
                                method_names = dex_lambda_name_spans(bundle.read(info))
                            if any(left <= start and end <= right for left, right in method_names):
                                compiler_name_matches.add((info.filename, start))
                                continue
                        require(False, f"Possible {kind} packaged in {info.filename}; inspect privately")
                overlap = data[-1024:]
                position += len(chunk)
        scanned += 1
    return {"entriesScanned": scanned, "patterns": list(SECRET_PATTERNS), "findings": 0,
            "verifiedCompilerMethodNameMatches": len(compiler_name_matches),
            "scope": "Known credential files and high-confidence secret patterns only; not proof that every possible credential format is absent."}


def inspect(path: Path) -> dict:
    """Archive safety, 16 KB ELF layout of every 64-bit native library, then the secret scan."""
    require(path.suffix in (".aab", ".apk"), "Expected an .aab or .apk file")
    is_aab = path.suffix == ".aab"
    libraries, abis = {}, set()
    with zipfile.ZipFile(path) as bundle:
        names = bundle.namelist()
        require(len(names) == len(set(names)), "Archive contains duplicate entries")
        for name in names:
            parts = PurePosixPath(name).parts
            require(not name.startswith("/") and ".." not in parts and "\\" not in name, f"Unsafe archive entry path: {name}")
            lib = (len(parts) == 4 and parts[1] == "lib") if is_aab else (len(parts) == 3 and parts[0] == "lib")
            if not (lib and parts[-1].endswith(".so")):
                continue
            abi = parts[-2]
            abis.add(abi)
            if abi not in ("arm64-v8a", "x86_64"):
                continue
            info = bundle.getinfo(name)
            require(info.file_size <= 256 * 1024 * 1024, "Native library exceeds inspection limit")
            with bundle.open(info) as library:
                prefix = library.read(128 * 1024)
            try:
                libraries[name] = elf_info(prefix, info.file_size, 183 if abi == "arm64-v8a" else 62)
            except InvalidRelease as error:
                raise InvalidRelease(f"{name}: {error}") from error
        secret_scan = check_embedded_secrets(bundle)
    return {"kind": "aab" if is_aab else "apk", "abis": sorted(abis), "nativeLibraries64": len(libraries),
            "relroWarnings": sorted({w for lib in libraries.values() for w in lib["warnings"]}),
            "embeddedSecretScan": secret_scan}


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Check an Android .aab/.apk for 16 KB page alignment and leaked secrets.")
    parser.add_argument("bundle", type=Path, help="path to the .aab or .apk")
    parser.add_argument("--output", type=Path, help="also write the JSON report here")
    args = parser.parse_args(argv)
    result = {"file": args.bundle.name, "notVerified": [
        "the 16 KB runtime itself (install on a 16 KB device or emulator)",
        "zip-level alignment of uncompressed .so files in an APK (zipalign -c -P 16 -v 4)",
        "Play signing, the uploaded build and its store declarations"]}
    try:
        result["checks"] = inspect(args.bundle)
        if not result["checks"]["nativeLibraries64"]:
            result["notVerified"].append("no 64-bit native libraries found, so no ELF layout was checked")
        result["passed"] = True
    except (OSError, ValueError, KeyError, zipfile.BadZipFile) as error:
        result["passed"] = False
        result["error"] = str(error)
    rendered = json.dumps(result, indent=2, ensure_ascii=False) + "\n"
    if args.output:
        args.output.parent.mkdir(parents=True, exist_ok=True)
        args.output.write_text(rendered, encoding="utf-8")
    print(rendered, end="")
    return 0 if result["passed"] else 1


if __name__ == "__main__":
    sys.exit(main())
