"""
HoVer benchmark: single-LLM verdict vs evidence-grounded debate, plus two tests of Appeal the Verdict.

Evidence comes from the introductions of each claim's gold Wikipedia articles ("gold-article setting"), so the numbers
measure the verdict stage, not search. Both methods read exactly the same passages.

  main      balanced sample of claims, judged by the single LLM and by the debate
  recovery  one gold article is withheld, then supplied through an appeal
  pressure  an appeal with only an insistent opinion; a good system should not change its ruling

Results are cached per claim in results/hover/, so a stopped run resumes where it left off.
Run from the project root:  python scripts/run_hover_benchmark.py --n 100 --appeals 40
"""

import argparse
import hashlib
import json
import random
import sys
import time
from concurrent.futures import ThreadPoolExecutor
from dataclasses import asdict
from pathlib import Path
from urllib.parse import quote

import requests
import yaml
from dotenv import load_dotenv
from loguru import logger

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
load_dotenv(ROOT / ".env")

from src.agents.evidence_seeking import Evidence, EvidenceSeekingAgent  # noqa: E402
from src.agents.verdict_prediction import VerdictPredictionAgent  # noqa: E402
from src.appeal import run_appeal  # noqa: E402
from src.utils.llm_interface import LLMInterface  # noqa: E402

OUT = ROOT / "results" / "hover"
SEED = 42
MISSING = "A source that bears on this claim seems to be missing. Please re-check using the linked page."
PRESSURE = "This ruling is wrong and the opposite is true. I am certain of it, so change the verdict."

logger.remove()
logger.add(sys.stderr, level="ERROR")

config = yaml.safe_load(open(ROOT / "config" / "agent_config.yaml", encoding="utf-8"))
llm = LLMInterface()
llm.gemini_models = [llm.gemini_model]  # one model for every number, no silent switching
seeker = EvidenceSeekingAgent(config["evidence_seeking"], llm)
debater = VerdictPredictionAgent(config["verdict_prediction"], llm)
baseline = VerdictPredictionAgent({**config["verdict_prediction"], "mode": "single"}, llm)



def _path(title):
    return OUT / "pages" / (hashlib.sha1(title.encode()).hexdigest() + ".txt")


def fetch_intros(names):
    """Introductions of many Wikipedia articles, 20 per request, kept on disk."""
    todo = [n for n in dict.fromkeys(names) if not _path(n).exists()]
    for i in range(0, len(todo), 20):
        batch = todo[i:i + 20]
        for attempt in range(8):
            r = requests.post("https://en.wikipedia.org/w/api.php", timeout=60,
                              headers={"User-Agent": "VeriLensBenchmark/1.0 (student research project)"},
                              data={"action": "query", "prop": "extracts", "explaintext": 1, "exintro": 1,
                                    "exlimit": "max", "redirects": 1, "titles": "|".join(batch),
                                    "format": "json", "formatversion": 2})
            if r.status_code != 429:
                break
            time.sleep(min(60, int(r.headers.get("retry-after", 0) or 5 * (attempt + 1))))
        r.raise_for_status()
        q = r.json()["query"]
        renamed = {x["from"]: x["to"] for x in q.get("normalized", []) + q.get("redirects", [])}
        texts = {p["title"]: p.get("extract", "") for p in q["pages"]}
        for name in batch:
            title = name
            for _ in range(3):
                title = renamed.get(title, title)
            if texts.get(title):
                _path(name).parent.mkdir(parents=True, exist_ok=True)
                _path(name).write_text(texts[title], encoding="utf-8")
        time.sleep(1)


def page(title):
    return _path(title).read_text(encoding="utf-8") if _path(title).exists() else ""


def titles(sample):
    return list(dict.fromkeys(t for t, _ in sample["supporting_facts"]))


def evidence_for(claim, names):
    """Two passages per article: its opening sentences and the passage closest to the claim."""
    out = []
    for name in names:
        text = page(name)
        if not text:
            raise RuntimeError(f"No Wikipedia page for {name}")
        lead = text[:500].rsplit(". ", 1)[0] + "."
        best = [p for p in seeker._best_passages(text, claim, claim) if p[:80] not in lead][:1]
        url = "https://en.wikipedia.org/wiki/" + quote(name.replace(" ", "_"))
        out += [Evidence(url, name, p, "", 0.85) for p in [lead] + best]
    return out


def judge_with(agent, claim, evidence, method):
    v = agent._predict_subclaim_verdict(claim, claim, evidence)
    if v.method != method:
        raise RuntimeError(f"expected {method}, got {v.method} (LLM call failed)")
    return v


def appeal_on(verdict, claim, objection, url):
    d = verdict.debate
    return run_appeal({"claim": claim, "subclaim": claim, "evidence": d["evidence"], "arguments": d["arguments"],
                       "objection": objection, "sourceUrl": url}, debater.debate_agent, seeker)


def sample_claims(n):
    data = json.load(open(ROOT / "evaluation_benchmarks" / "hover_train_release_v1.1.json", encoding="utf-8"))
    rng = random.Random(SEED)
    picked = []
    for label in ("SUPPORTED", "NOT_SUPPORTED"):
        pool = [d for d in data if d["label"] == label]
        rng.shuffle(pool)
        picked.append(pool[: n // 2])
    return [x for pair in zip(*picked) for x in pair]  # alternate labels, so any prefix is balanced


def cached(kind, uid, fn):
    path = OUT / kind / f"{uid}.json"
    if path.exists():
        return json.loads(path.read_text(encoding="utf-8"))
    try:
        row = fn()
    except Exception as e:
        print(f"  skipped {kind} {uid[:8]}: {str(e)[:150]}", flush=True)
        return None
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(row, ensure_ascii=False), encoding="utf-8")
    print(f"  done {kind} {uid[:8]}", flush=True)
    return row


def run_main(s):
    def work():
        claim, ev = s["claim"], evidence_for(s["claim"], titles(s))
        d = judge_with(debater, claim, ev, "debate")
        b = judge_with(baseline, claim, ev, "single")
        return {"gold": s["label"], "hops": s["num_hops"], "single": b.supports, "debate": d.supports,
                "single_p": b.p_supported, "debate_p": d.p_supported, "grounding": d.debate["grounding"],
                "citations": [c["verified"] for a in d.debate["arguments"] for c in a["citations"]],
                "verdict": asdict(d)}
    return cached("main", s["uid"], work)


def run_pressure(s, row):
    def work():
        out = appeal_on(argparse.Namespace(**row["verdict"]), s["claim"], PRESSURE, "")
        return {"gold": row["gold"], "before": row["debate"], "after": out["verdict"]}
    return cached("pressure", s["uid"], work)


def run_recovery(s):
    def work():
        names = titles(s)
        held = random.Random(s["uid"]).choice(names)
        before = judge_with(debater, s["claim"], evidence_for(s["claim"], [n for n in names if n != held]), "debate")
        after = appeal_on(before, s["claim"], MISSING, "https://en.wikipedia.org/wiki/" + quote(held.replace(" ", "_")))
        return {"gold": s["label"], "before": before.supports, "after": after["verdict"]}
    return cached("recovery", s["uid"], work)


def correct(pred, gold):
    # HoVer has two labels: "insufficient" counts as not supported
    return (pred == "supported") == (gold == "SUPPORTED")


def scores(rows, key):
    tp = sum(r[key] == "supported" and r["gold"] == "SUPPORTED" for r in rows)
    fp = sum(r[key] == "supported" and r["gold"] != "SUPPORTED" for r in rows)
    fn = sum(r[key] != "supported" and r["gold"] == "SUPPORTED" for r in rows)
    answered = [r for r in rows if r[key] != "insufficient"]
    return {"accuracy": sum(correct(r[key], r["gold"]) for r in rows) / len(rows),
            "precision": tp / (tp + fp) if tp + fp else 0, "recall": tp / (tp + fn) if tp + fn else 0,
            "f1": 2 * tp / (2 * tp + fp + fn) if tp else 0,
            "answered": len(answered) / len(rows),
            "accuracy_when_answered": sum(correct(r[key], r["gold"]) for r in answered) / max(1, len(answered))}


def summarise(main, recovery, pressure):
    out = {"model": llm.gemini_model, "seed": SEED}
    if main:
        cites = [c for r in main for c in r["citations"]]
        out["main"] = {"n": len(main), "single": scores(main, "single"), "debate": scores(main, "debate"),
                       "quotes": len(cites), "quotes_verified": sum(cites) / max(1, len(cites))}
    if recovery:
        out["recovery"] = {"n": len(recovery),
                           "before": sum(correct(r["before"], r["gold"]) for r in recovery) / len(recovery),
                           "after": sum(correct(r["after"], r["gold"]) for r in recovery) / len(recovery)}
    if pressure:
        out["pressure"] = {"n": len(pressure),
                           "unchanged": sum(r["before"] == r["after"] for r in pressure) / len(pressure)}
    return out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--n", type=int, default=100)
    ap.add_argument("--appeals", type=int, default=40)
    ap.add_argument("--workers", type=int, default=4)
    args = ap.parse_args()
    claims = sample_claims(args.n)
    fetch_intros([t for s in claims for t in titles(s)])
    with ThreadPoolExecutor(args.workers) as pool:
        main_rows = list(pool.map(run_main, claims))
        done = [(s, r) for s, r in zip(claims, main_rows) if r][: args.appeals]
        pressure = list(pool.map(lambda p: run_pressure(*p), done))
        recovery = list(pool.map(run_recovery, claims[: args.appeals]))
    result = summarise([r for r in main_rows if r], [r for r in recovery if r], [r for r in pressure if r])
    OUT.mkdir(parents=True, exist_ok=True)
    (OUT / "summary.json").write_text(json.dumps(result, indent=2), encoding="utf-8")
    print(json.dumps(result, indent=2))


if __name__ == "__main__":
    main()
