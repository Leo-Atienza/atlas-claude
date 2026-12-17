"""One error type for every lane, so the CLI and GUI branch on a code instead of a dozen classes.

The codes and their stop rules come from ATLAS reach (SK-161):

- BAD_INPUT         fix the argument
- UNSUPPORTED       the URL needs another tool (``hint`` names it)
- NOT_FOUND         deleted, private or mistyped
- NEED_LOGIN        the content sits behind a login; never send passwords or cookies
- PLATFORM_BLOCKED  the site refused this machine; do not retry in a loop
- RATE_LIMITED      wait (``retry_after`` when the site gave one), then try once more
- TIMEOUT           the site did not answer in time
- UPSTREAM_BROKEN   the site or a dependency failed
- NEED_SETUP        a local tool is missing
- EMPTY             the page loaded but held no readable content (never saved as an empty file)
"""
import re

BACKOFF_HINT = "Stop this attempt: do not retry in a loop or switch tools to get around it."

_EXIT_CODES = {"BAD_INPUT": 2, "UNSUPPORTED": 2, "NOT_FOUND": 3, "RATE_LIMITED": 4}

_URL_USERINFO_RE = re.compile(r"([a-z][a-z0-9+.-]{0,19}://)[^/\s@]+@", re.IGNORECASE)
_SECRET_QUERY_RE = re.compile(
    r"([?&#](?:access[_-]?token|auth[_-]?token|token|bearer|api[_-]?key|key|password|"
    r"secret|signature|sig|session(?:id)?|cookie)=)[^&#\s]*",
    re.IGNORECASE,
)


def scrub(text: object) -> str:
    """Redact URL credentials and secret query values before a message is shown or saved."""
    cleaned = _URL_USERINFO_RE.sub(r"\1***@", str(text))
    return _SECRET_QUERY_RE.sub(r"\1***", cleaned)


class ScrapeError(Exception):
    def __init__(
        self,
        code: str,
        message: str,
        hint: str = "",
        *,
        retry_after: float | None = None,
    ) -> None:
        super().__init__(scrub(message))
        self.code = code
        self.message = scrub(message)
        self.hint = hint
        self.retry_after = retry_after

    @property
    def exit_code(self) -> int:
        return _EXIT_CODES.get(self.code, 1)

    def to_dict(self) -> dict:
        data = {"code": self.code, "message": self.message, "hint": self.hint}
        if self.retry_after is not None:
            data["retry_after_seconds"] = self.retry_after
        return data

    def __str__(self) -> str:
        text = f"{self.code}: {self.message}"
        return f"{text} Hint: {self.hint}" if self.hint else text


def status_error(status: int, platform: str, *, retry_after: float | None = None) -> ScrapeError:
    """Map an HTTP error status to the code a caller should act on."""
    if status == 401:
        return ScrapeError(
            "NEED_LOGIN",
            f"{platform} wants a login (401).",
            "Logged-in content is out of scope: open it in your own browser.",
        )
    if status == 403:
        return ScrapeError("PLATFORM_BLOCKED", f"{platform} refused access (403).", BACKOFF_HINT)
    if status in (404, 410):
        return ScrapeError(
            "NOT_FOUND",
            f"{platform} says the content does not exist ({status}).",
            "Check the link.",
        )
    if status == 429:
        return ScrapeError(
            "RATE_LIMITED",
            f"{platform} rate-limited this machine (429).",
            BACKOFF_HINT,
            retry_after=retry_after,
        )
    return ScrapeError(
        "UPSTREAM_BROKEN",
        f"{platform} answered HTTP {status}.",
        "Site-side failure: try once later.",
    )
