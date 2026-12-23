# Chowkidar

The night watchman for my repos. Chowkidar is the guard who walks the street at 2 AM blowing a whistle so everyone else can sleep. Mine does the same for the stuff I ship.

I'm a Year 2 student in Nepal. My flagship, DeadlineDai, runs on a free tier. My CI can go red while I'm in class. Deadlines close in timezones I have to convert at midnight. I can't watch all of that, and honestly I shouldn't have to.

So Chowkidar runs a pass every 15 minutes through the night. Each pass checks my live site's health, my latest GitHub Actions run, and which opportunities close within a week. The README check only runs when `WATCH_DIR` is set; then it checks that project's README for scripts that don't exist. Two agents on Omega read that evidence. The inspector writes plain notes on what's broken. The reviewer checks those notes against the same evidence, because a small local model can invent a cause if you let it. Overnight showed the reviewer can get it wrong too.

In the morning I get one report per pass plus a shift summary. Findings from the checks first, agent opinions second, clearly separated. If a number in the report is wrong, I want to know. Same rule as my football predictions.

## Run it

You need Node 22.18 or later. For a real model, install Ollama and pull a small one. It runs free on your own machine, which matters when you can't pay for API keys.

```
npm install
ollama pull qwen2.5:3b
export NIGHT_MODEL=ollama:qwen2.5:3b
npm run pass -- tonight
cat runs/tonight.md
```

On Windows PowerShell, which is where I actually run this, the env var form is different:

```powershell
$env:NIGHT_MODEL = "ollama:qwen2.5:3b"; npm run pass -- tonight
Get-Content runs/tonight.md
```

No Ollama yet? `NIGHT_MODEL=echo npm run pass -- smoke` runs the whole pipeline keyless. The agent notes will just echo your prompt back. Useless notes, honest plumbing test.

One thing I learned the first morning: the public GitHub API rate-limits you fast, and then the CI check can only say UNKNOWN. That's honest, but useless if it happens all night. Set `GITHUB_TOKEN` in your environment if you have one. It stays on your machine, it's never written to a report.

For the full shift:

```
npm start
```

That runs passes for 6 hours (`SHIFT_HOURS` to change, `PASS_EVERY_MIN` for the gap). If a previous pass was interrupted, `npm start` finishes that pass first. Logs land in `runs/`, one JSON line per event, one Markdown report per pass.

## Pull the plug

Kill it mid-pass. Go on.

```
PAUSE_FOR_DRILL=1 npm run pass -- drill
# Ctrl+C when you see drill_pause
npm run pass -- drill
```

PowerShell: `$env:PAUSE_FOR_DRILL = "1"; npm run pass -- drill`, Ctrl+C, then run `Remove-Item Env:PAUSE_FOR_DRILL` before the resume pass: `npm run pass -- drill`.

State is checkpointed after every step, written to a temp file and renamed over the old one, so a crash loses at most the step that was running. Resume skips finished steps. The log shows which steps were already done when it came back. That's the evidence, not just a report that looks finished.

## Honest limitations

- The agents explain evidence, they don't fix anything yet. Opening PRs overnight scares me a bit. Maybe later, with a human approving in the morning.
- A 3B local model writes okay notes and sometimes wrong ones. The reviewer often got it wrong overnight; in the 11:12 pm report it contradicted the timeout evidence. That's why findings never come from the model, and why I treat the agent notes as unverified.
- The README check only runs when `WATCH_DIR` is set. Without it, that check is skipped.
- GitHub checks use the public API, so private repos aren't covered yet.
- It watches my stuff, hardcoded in `src/shift.mjs`. Making it configurable for other people is next, if it survives its first real nights.

## First overnight run

The overnight run used commit `5779ac3`, before today's fixes. Problems were flagged in 2 of 24 passes. At 9:42 pm the GitHub CI request failed, so the real CI state was unknown. At 11:12 pm the site and deadline requests timed out. I haven't confirmed either cause. I'm not claiming cold start.

The reviewer got things wrong in the 11:12 pm report too. It said the evidence did not support the timeout claims, even though the evidence was the two timeouts. So read the reviewer as a second opinion, not as proof.

## How it was built

I built this during WeMakeDevs Night Shift (17-23 Dec 2026). Most of the code was written with Muse (my assistant POOKIE). Tirion made a few fixes, including the Dec 22 Sonar fix and the Dec 23 mentor-review fixes. My brother reviewed it on Dec 23 and caught the overclaims; Muse also reviewed. AI tools used: Muse assistant POOKIE, Tirion, and the Omega agents on local Ollama. I also got mentor review advice on Dec 23. Tirion's Dec 22 Sonar fix was on free ChatGPT sign-in; DeepSeek was only added Dec 23. Today's fixes used Tirion with DeepSeek. Tirion made real commits on my laptop, including the Dec 22 fix for the SonarQube-flagged unhandled promise in `src/shift.mjs` (commit `e6894f5`; tests 17/17 then, 21/21 after today's tests). The overnight run used commit `5779ac3`, before today's fixes. AI assistance was used, and I'm not hiding that. The checks and the checkpoint design are mine to defend.
