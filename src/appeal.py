"""
Appeal the Verdict: a user challenges a ruling with an objection and, optionally, a source link.
Passages from the link join the evidence, then the debate runs one more round and the judge re-rules.
"""

import ipaddress
import socket
from typing import Any, Dict, List
from urllib.parse import urljoin, urlparse

import requests
from bs4 import BeautifulSoup


def _check_public(url: str) -> None:
    """The link comes from a user, so refuse addresses inside our own machine or network."""
    parts = urlparse(url)
    if parts.scheme not in ("http", "https") or not parts.hostname:
        raise ValueError("The source must be a web link starting with http or https.")
    for info in socket.getaddrinfo(parts.hostname, None):
        if not ipaddress.ip_address(info[4][0]).is_global:
            raise ValueError("That address is not a public web page.")


def _download(url: str) -> str:
    headers = {"User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36"}
    for _ in range(4):  # follow redirects by hand so every hop is checked
        _check_public(url)
        resp = requests.get(url, headers=headers, timeout=15, allow_redirects=False)
        if resp.is_redirect:
            url = urljoin(url, resp.headers["location"])
            continue
        resp.raise_for_status()
        return resp.text
    raise ValueError("Too many redirects on that link.")


def source_passages(url: str, subclaim: str, objection: str, seeker) -> List[Dict[str, Any]]:
    soup = BeautifulSoup(_download(url), "lxml")
    text = seeker.scraper._extract_main_content(soup)
    passages = seeker._best_passages(text, objection, subclaim)
    if not passages:
        raise ValueError("Nothing on that page is about this claim.")
    domain = urlparse(url).netloc.replace("www.", "")
    score = seeker.credibility.assess(url)
    return [{"source_name": domain, "source_url": url, "passage": p, "credibility": score} for p in passages]


def run_appeal(payload: Dict[str, Any], debate_agent, seeker, on_event=None) -> Dict[str, Any]:
    objection = str(payload["objection"]).strip()
    url = str(payload.get("sourceUrl") or "").strip()
    added = source_passages(url, payload["subclaim"], objection, seeker) if url else []
    result = debate_agent.appeal(
        claim=payload["claim"], subclaim=payload["subclaim"], evidence=payload["evidence"],
        arguments=payload["arguments"], objection=objection, new_evidence=added, on_event=on_event)
    result["sourceUrl"] = url
    return result
