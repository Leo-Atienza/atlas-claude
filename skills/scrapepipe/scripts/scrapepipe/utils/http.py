import random
import time
from typing import Callable

import requests

from scrapepipe.errors import BACKOFF_HINT, ScrapeError, status_error

_RETRY_STATUS_CODES = {429, 500, 502, 503, 504}
_DEFAULT_MAX_RETRIES = 4
_DEFAULT_BASE_DELAY = 2.0
_DEFAULT_MAX_DELAY = 60.0

USER_AGENT = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) ScrapePipe/3.0"


def get_with_retry(
    url: str,
    *,
    headers: dict | None = None,
    params: dict | None = None,
    timeout: float = 15,
    max_retries: int = _DEFAULT_MAX_RETRIES,
    base_delay: float = _DEFAULT_BASE_DELAY,
    max_delay: float = _DEFAULT_MAX_DELAY,
    on_retry: Callable[[int, float, int], None] | None = None,
    sleep_fn: Callable[[float], None] = time.sleep,
) -> requests.Response:
    """GET with exponential-backoff retry on 429 and 5xx responses.

    Honors the ``Retry-After`` header when present. Raises a ``RATE_LIMITED``
    :class:`ScrapeError` if all retries are exhausted on a 429.
    """
    last_status = 0
    for attempt in range(max_retries + 1):
        response = requests.get(url, headers=headers, params=params, timeout=timeout)
        last_status = response.status_code

        if response.status_code not in _RETRY_STATUS_CODES:
            return response

        if attempt >= max_retries:
            if response.status_code == 429:
                raise ScrapeError(
                    "RATE_LIMITED",
                    f"Rate-limited after {attempt + 1} attempt(s) on {url} (last status: {last_status}).",
                    BACKOFF_HINT,
                )
            return response

        delay = _compute_delay(
            response, attempt, base_delay=base_delay, max_delay=max_delay
        )
        if on_retry:
            on_retry(attempt + 1, delay, response.status_code)
        sleep_fn(delay)

    return response


def get_checked(
    url: str,
    *,
    platform: str,
    headers: dict | None = None,
    params: dict | None = None,
    timeout: float = 15,
    on_retry: Callable[[int, float, int], None] | None = None,
) -> requests.Response:
    """GET with retry, then turn network failures and error statuses into a :class:`ScrapeError`."""
    try:
        response = get_with_retry(
            url, headers=headers, params=params, timeout=timeout, on_retry=on_retry
        )
    except requests.Timeout as exc:
        raise ScrapeError("TIMEOUT", f"{platform} did not answer in {timeout}s.", BACKOFF_HINT) from exc
    except requests.RequestException as exc:
        raise ScrapeError(
            "UPSTREAM_BROKEN",
            f"Network error reaching {platform}: {exc}",
            "Check the connection once; do not loop.",
        ) from exc
    if not response.ok:
        raise status_error(
            response.status_code,
            platform,
            retry_after=_retry_after_seconds(response),
        )
    return response


def _retry_after_seconds(response: requests.Response) -> float | None:
    try:
        return float(response.headers.get("Retry-After", ""))
    except ValueError:
        return None


def _compute_delay(
    response: requests.Response,
    attempt: int,
    *,
    base_delay: float,
    max_delay: float,
) -> float:
    retry_after = _retry_after_seconds(response)
    if retry_after is not None:
        return min(retry_after, max_delay)
    backoff = base_delay * (2**attempt)
    jitter = random.uniform(0, base_delay)
    return min(backoff + jitter, max_delay)
