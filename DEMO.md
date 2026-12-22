# Demo video script, under 3 minutes

Record Dec 23 after the real 6-hour run. Screen recording plus voice.
Read it like you talk, not like an announcer. If a line sounds like
someone else, change the line.

## Before recording

- Tirion open in the repo, one real change from a Tirion session visible
  in git log.
- Terminal ready with the overnight run's `runs/shift-summary.md` and one
  morning report open in tabs.
- SonarQube Cloud project page open, quality gate on main passing,
  commit SHA visible.
- A fresh pass ready to run live with the real Ollama model. Test it once
  before recording so the timing is known. If a pass takes over 40
  seconds, pre-run it and show the log instead, and say so.

## Script

**0:00, the problem (show DeadlineDai live site, briefly)**
"I'm Nishant, Year 2 student in Nepal. This is DeadlineDai, my site for
Nepali students. It runs on a free tier that sleeps. My CI can go red
while I'm in class. Deadlines close in EST and I convert them at
midnight. So I built a night watchman. Chowkidar."

**0:25, Tirion (show Tirion session and git log)**
"I built it with Tirion during this hackathon. Here's a change from a
Tirion session, and the commits around it. The design calls were mine:
deterministic checks first, agents only explain."

**0:50, one pass live (terminal)**
Run one pass. While it runs: "Every 15 minutes it checks the site's
health, the latest CI run on main, whether my README mentions scripts
that exist, and what closes within a week. Two Omega agents read that
evidence. Inspector writes notes. Reviewer checks the notes against the
same evidence, because a 3B local model will invent a cause if you let
it. It runs on Ollama on my own laptop. No API key, which matters when
you can't pay for one."

**1:35, pull the plug (terminal, longest segment)**
Start with the drill pause, Ctrl+C mid-pass. "Killing it mid-pass now."
Resume with the same id. Point at the log line showing resumed steps.
"It checkpointed after every step, temp file then rename. On resume it
skips finished work instead of starting over or pretending. The log is
the evidence, not just a report that looks finished."

**2:10, SonarQube (browser)**
"SonarQube Cloud, quality gate passing on main, this commit." Pause
long enough to read the SHA.

**2:25, the 6-hour run (shift summary, then a morning report)**
"This ran unattended last night while I slept. Start and end times,
every pass, in Nepal time. And this is what I woke up to." Show the
verdict line first, then problems or the quiet-night line, then where
agent notes are separated from findings. "Findings come from checks.
Agent opinions are labelled unverified until I look. Same rule as my
football predictions. If a number is wrong, I want to know."

**2:50, close, honest**
"What it doesn't do yet: it explains, it doesn't fix. Opening PRs
overnight scares me a bit. That's next, with a human approving in the
morning."

## Rules check before upload

- Tirion visible, agents running visible, pull-the-plug visible.
  All three are required.
- Under 3:00. Trim the live pass first if it runs long.
- No staged logs. Only the real overnight run's files on screen.
- AI assistance is stated in the README and the submission text.
  Say it in the video too if there's a spare breath.
