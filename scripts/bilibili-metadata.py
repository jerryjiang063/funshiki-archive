"""Fetch a verified video title and page names from the publisher API."""
import http.cookiejar
import json
import re
import sys
import urllib.request
from pathlib import Path


def fetch(bvid, model_root):
    if not re.fullmatch(r"BV[0-9A-Za-z]{10}", bvid):
        raise ValueError("Invalid BV identifier")
    cookies = http.cookiejar.MozillaCookieJar(str(Path(model_root) / "录播/cookies.txt"))
    if Path(cookies.filename).is_file():
        cookies.load(ignore_discard=True, ignore_expires=True)
    client = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(cookies))
    url = f"https://api.bilibili.com/x/web-interface/view?bvid={bvid}"
    req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36", "Referer": "https://www.bilibili.com/"})
    with client.open(req, timeout=25) as response:
        video = json.load(response)["data"]
    if video["bvid"] != bvid or not video["title"].strip() or not video["pages"]:
        raise ValueError(f"Unverified metadata for {bvid}")
    return {"title": video["title"], "pages": [
        {"p": part["page"], "name": part["part"]} for part in video["pages"]]}


if __name__ == "__main__":
    print(json.dumps(fetch(*sys.argv[1:])))
