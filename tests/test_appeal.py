import json

import pytest

from src.agents.debate import DebateAgent
from src.appeal import _check_public


class FakeLLM:
    def __init__(self):
        self.prompts = []

    def generate(self, prompt):
        self.prompts.append(prompt)
        if "Judge" in prompt.splitlines()[0]:
            return json.dumps({"p_supported": 0.9, "p_refuted": 0.05, "p_insufficient": 0.05})
        return json.dumps({"argument": "x", "citations": [{"id": "E2", "quote": "landed near the south pole"}]})


def test_appeal_adds_evidence_and_rules_again():
    llm = FakeLLM()
    prompts = {"debate_advocate": "{role_name} {stance_instruction} {claim} {subclaim} {evidence} {transcript} {round}",
               "debate_judge": "Judge {claim} {subclaim} {evidence} {transcript}"}
    old = [{"id": "E1", "source_name": "a", "source_url": "https://a.org", "passage": "Old text.", "credibility": 0.8}]
    new = [{"source_name": "b", "source_url": "https://b.org", "passage": "It landed near the south pole.",
            "credibility": 0.9}]
    out = DebateAgent(llm, prompts).appeal("c", "s", old, [], "please check the new source", new)
    assert out["verdict"] == "supported"
    assert out["evidence"][0]["id"] == "E2"
    assert all(a["citations"][0]["verified"] for a in out["arguments"])
    assert "NOT evidence" in llm.prompts[-1]


@pytest.mark.parametrize("url", ["http://127.0.0.1/x", "http://localhost:8000", "file:///etc/passwd",
                                 "http://192.168.1.1/"])
def test_private_addresses_are_refused(url):
    with pytest.raises(ValueError):
        _check_public(url)
