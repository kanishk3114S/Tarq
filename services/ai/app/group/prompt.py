"""What one agent sees, inside a fixed budget (PRD 44.2). The rules never hold a word of the person."""

from collections.abc import Mapping, Sequence
from typing import Any

from app.duo.prompt import BLOCKS as OPPONENT
from app.duo.prompt import trim
from app.evaluation.wording import TEMPLATE
from app.graphs.group_speaker import SIDES, other
from app.prompts import data, fill, render

BLOCKS = "group/blocks.v1.json"


def agent_messages(
    request: Mapping[str, Any],
    agent: str,
    task: str,
    *,
    agents: Mapping[str, Any],
    words: tuple[int, int],
    owed: Sequence[Mapping[str, Any]],
    recent: Sequence[Mapping[str, Any]],
    summary: str,
    repair: Sequence[str] = (),
) -> tuple[str, str]:
    """System and user message for one agent. ``repair`` names what was wrong with its first try."""
    blocks, shared, side = data(BLOCKS), data(OPPONENT), SIDES[agent]
    system = render(
        "group/agent.v1.md",
        my_name=agents[agent]["name"],
        other_name=agents[other(agent)]["name"],
        side=side,
        trait=blocks["traits"][agent],
        difficulty=shared["difficulty"][request["difficulty"]],
        task=blocks["tasks"][task],
        min_words=str(words[0]),
        max_words=str(words[1]),
        language_name=data(TEMPLATE)["language_names"][request["language"]],
        careful=shared["careful"] if request["careful"] else "",
    )
    speakers = {"user": "PERSON", "moderator": "MODERATOR"} | {
        key: f"YOU ({item['name']})" if key == agent else item["name"] for key, item in agents.items()
    }
    body: dict[str, Any] = {
        "proposition": request["proposition"],
        "your_side": side,
        "facts": [dict(item) for item in request["evidence_pack"]],
        "owed_to_the_person": [{"id": debt["id"], "they_said": debt["text"]} for debt in owed],
        "summary": summary,
        "recent_turns": [{"speaker": speakers[item["speaker"]], "text": item["text"]} for item in recent],
    }
    if repair:
        body["repair"] = [fill(blocks["repairs"][name], side=side) for name in repair]
    return system, trim(system, body)


def safe_line(agent: str, language: str, claim: str | None, *, is_closing: bool) -> str:
    """Reviewed words for when a model fails its checks twice. It holds its side and answers the person."""
    blocks = data(BLOCKS)
    kind = "close" if is_closing else "answer" if claim else "stay"
    side = blocks["sides"][language][SIDES[agent]]
    return fill(blocks["safe"][language][kind], side=side, claim=(claim or "").rstrip(" .।"))
