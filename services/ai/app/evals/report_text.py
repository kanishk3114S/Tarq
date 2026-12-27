"""A report as Markdown, in the order of PRD 11, for reading on the command line."""

from typing import Any

STAND_IN = (
    "> **Test output.** A stand-in wrote the levels and the wording. It shows that the parts work together. "
    "It is not feedback."
)
REASONS = {
    "too_short": "That was too short to judge fairly. Aim for at least a minute.",
    "too_few_turns": "At least two contributions are needed before a discussion can be judged.",
    "unsupported_language": "This language is not supported yet.",
    "check_transcript": "The recording was hard to hear. Check the transcript first.",
    "safety_stop": "The debate stopped. No score is given.",
    "judge_failed": "The judgement could not be verified, so no score is given.",
    "provider_failed": "The model could not be reached, so no score is given.",
}


def _where(quote: dict[str, Any]) -> str:
    if quote["start_ms"] is None:
        return str(quote["segment_id"])
    seconds = quote["start_ms"] // 1000
    return f"{quote['segment_id']}, {seconds // 60}:{seconds % 60:02d}"


def _quote(quote: dict[str, Any]) -> str:
    return f"> {quote['text']} ({_where(quote)})"


def _session(request: dict[str, Any], result: dict[str, Any]) -> list[str]:
    usage = result["usage"]
    cost = "unknown" if usage["cost_usd"] is None else f"${usage['cost_usd']:.5f}"
    return [
        "## Session",
        "",
        f"- Topic: {request['proposition']}",
        f"- Side: {request['position']}. Mode: {request['mode']}. Language: {request['language']}.",
        f"- Words: {result['user_words']}. Changed after transcription: {result['edited_ratio']:.0%}.",
        f"- Evaluator: {result['evaluator_version']}. Model calls: {usage['llm_calls']}. "
        f"Tokens: {usage['input_tokens']} in, {usage['output_tokens']} out. Cost: {cost}. "
        f"Time: {usage['latency_ms']} ms.",
    ]


def as_markdown(request: dict[str, Any], result: dict[str, Any], *, stand_in: bool) -> str:
    lines = ["# Debate report", ""]
    if stand_in:
        lines += [STAND_IN, ""]
    report = result["report"]
    if report is None:
        return "\n".join([*lines, REASONS[result["reason"]], "", *_session(request, result), ""])
    names = {row["key"]: row["name"] for row in result["criteria"]}
    labels = "".join(f" [{label.replace('_', ' ')}]" for label in result["labels"])
    lines += [
        report["verdict"],
        "",
        f"**{result['overall']} of 96: {result['level_name']}**{labels}",
        "",
        "## Work on this next",
        "",
        f"{names[report['next_step']['criterion']]}: {report['next_step']['instruction']}",
        "",
    ]
    if report["strongest"]:
        lines += ["## Strongest argument", "", _quote(report["strongest"]["quote"]), ""]
        lines += [report["strongest"]["why_it_worked"], ""]
    if report["weakest"]:
        lines += ["## Weakest arguments", ""]
    for number, item in enumerate(report["weakest"], start=1):
        lines += [
            f"### {number}. {names[item['criterion']]}",
            "",
            _quote(item["quote"]),
            "",
            f"{item['weakness']} {item['why_it_matters']}",
            "",
            f"**{item['label']}:** {item['stronger_version']}",
            "",
        ]
    lines += ["## Criteria", "", "| Criterion | Weight | Level | Score |", "| --- | ---: | --- | ---: |"]
    for row in result["criteria"]:
        name, score = (
            row["level_name"] or "Not enough to judge",
            "none" if row["score"] is None else row["score"],
        )
        lines.append(f"| {row['name']} | {row['weight']} | {name} | {score} |")
    lines.append("")
    for row in result["criteria"]:
        if row["reason"]:
            lines += [f"**{row['name']}.** {row['reason']} {row['improvement'] or ''}".strip(), ""]
            lines += [f"{_quote(quote)}\n" for quote in row["quotes"]]
    for title, texts in (
        ("Missing perspectives", report["missing_perspectives"]),
        ("Counterarguments you did not meet", report["missed_counterarguments"]),
        (
            "Needs support",
            [f"{item['quote']['text']} ({_where(item['quote'])})" for item in report["needs_support"]],
        ),
        (
            "Reasoning slips",
            [
                f"{item['type'].replace('_', ' ')}: {item['quote']['text']} {item['explanation']}"
                for item in report["reasoning_slips"]
            ],
        ),
    ):
        if texts:
            lines += [f"## {title}", "", *(f"- {text}" for text in texts), ""]
    return "\n".join([*lines, *_session(request, result), ""])
