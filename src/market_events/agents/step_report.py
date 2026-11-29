"""Small result shared by the ranking agents so the UI can explain their work."""

from dataclasses import dataclass, field


@dataclass(frozen=True)
class StepReport:
    summary: str
    counts: dict[str, int] = field(default_factory=dict)
    status: str = "completed"
