"""One polite way to ask a public server for a file: patient, and tries again."""
import time

import requests

SESSION = requests.Session()
SESSION.mount("https://", requests.adapters.HTTPAdapter(pool_maxsize=32))


def get(url, tries=5, timeout=45, **kw):
    """The response, or None when the server says the file does not exist. With `json`, it asks by POST."""
    for attempt in range(tries):
        try:
            r = SESSION.request("POST" if "json" in kw else "GET", url, timeout=timeout, **kw)
            if r.status_code == 404:
                return None
            if r.status_code != 429 and r.status_code < 500:
                r.raise_for_status()
                return r
            error = requests.HTTPError(f"{r.status_code} from {url}")
        except (requests.ConnectionError, requests.Timeout) as e:
            error = e
        if attempt < tries - 1:
            time.sleep(3 * 2 ** attempt)
    raise error
