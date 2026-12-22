# Night Shift sprint, Dec 22-23 (Nepal time)

Deadline: Dec 23, 11:59 PM IST = Dec 24, 12:14 AM NPT. Solo. Project: Chowkidar.

The 6-hour unattended run is the long pole. Everything else fits around it.
Latest safe start for the run: Dec 23, 5:00 PM NPT. Better: night of Dec 22-23
while sleeping, so Dec 23 is for the demo video and submission, not panic.

## Dec 22 morning, setup (about 2 hours, Nishant at laptop)

1. Install Tirion on Windows. PowerShell, not as admin, command from tirioncode.com.
   Open it, pick a model: sign in with ChatGPT (Plus already paid) or GitHub
   Copilot, or Ollama local. Screenshot Tirion working in the repo for the demo.
   Rules say build with Tirion, so make at least a few real commits through it
   and keep the session visible in the video. Don't fake this part.
2. Install Ollama, pull qwen2.5:3b (about 2 GB). Check `ollama run qwen2.5:3b "hi"`.
3. Node 22.18+ check: `node -v`. Clone or copy this repo, `npm install`, `npm test`.
4. One real pass (PowerShell syntax, bash `VAR=...` form will not work):
   `$env:NIGHT_MODEL = "ollama:qwen2.5:3b"; npm run pass -- first-real`.
   Read the report. Tune agent prompts if notes are nonsense.
5. Create public GitHub repo (started inside the Dec 17-23 window, fine),
   push main. Add LICENSE, topics, description with the live morning report idea.
6. SonarQube Cloud: sign up at sonarcloud.io with GitHub, import the repo,
   automatic analysis on. Wait for first analysis, check quality gate on main.
   Fix what it flags. Small codebase, should pass. Screenshot the gate.
   Connect Tirion to SonarQube via TDM if it offers, select the project.

## Dec 22 afternoon, build (Tirion sessions, commit as you go)

7. Point WATCH_DIR at a local clone of deadlinedai so readme-scripts check runs.
8. Pull-the-plug drill once, on camera if possible (PowerShell):
   `$env:PAUSE_FOR_DRILL = "1"; npm run pass -- drill`, Ctrl+C at drill_pause,
   then `npm run pass -- drill` again and show log lines with resumed steps.
9. Polish morning report formatting. This is a prize category on its own
   (AirPods). Make it read like a handover note, not a log dump.
10. Star Omega on GitHub (HomeView draw, free entry). Optional social post
    for the keyboard prize, only if time is comfortable.

## Dec 22 night, the 6-hour run

11. Laptop plugged in, sleep disabled, lid open or external power settings set
    so it stays awake. Start before bed, around 11 PM NPT:
    `$env:NIGHT_MODEL = "ollama:qwen2.5:3b"; npm start` (PowerShell)
    Passes every 15 minutes, about 24 passes. Logs in runs/, shift log shows
    start and end timestamps. Do not touch it. Unattended means unattended.
12. Morning Dec 23: check runs/, pick the best morning report, commit logs
    (safe portions only, no credentials, no private checkpoints beyond state).

## Dec 23, demo and submit

13. Demo video, 3 minutes max, script below. Record screen plus voice.
    Phone camera on the laptop screen is acceptable, screen recording is better.
14. Final push, confirm SonarQube gate still passing on the exact main commit.
15. Submit on WeMakeDevs project page by 10 PM NPT, two hours early:
    public repo link, SonarQube Cloud project link, 6-hour run log,
    demo video, feedback form. Then stop touching it.

## Demo script outline (under 3 minutes)

- 0:00 The problem in one line. My site sleeps, CI breaks while I'm in class,
  deadlines close in EST. I built a night watchman.
- 0:20 Show Tirion open in the repo, one real change made through it.
- 0:40 Run one pass live. Show evidence lines, inspector notes, reviewer check.
- 1:10 Pull the plug. Start with PAUSE_FOR_DRILL=1, Ctrl+C at drill_pause,
  resume, point at the log showing finished steps skipped. Longest segment.
- 2:00 SonarQube gate passing on main, commit SHA visible.
- 2:20 The 6-hour run: shift log start/end timestamps, pass count,
  then the morning report on screen long enough to read.
- 2:50 Close. What it doesn't do yet, in one honest sentence.

## Risks

- Ollama too slow on the laptop: passes every 15 min still fine, notes are short.
  Fallback is a free-tier API model string in NIGHT_MODEL, but local is the story.
- SonarQube gate fails on something silly: fix Dec 22, never Dec 23 evening.
- Laptop sleeps mid-run: power settings are step 11, check before bed.
- Tirion model sign-in trouble: ChatGPT sign-in first, Ollama as backup.
