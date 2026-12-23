# Chowkidar

The night watchman for my repos. Chowkidar is the guard who walks the street at 2 AM blowing a whistle so everyone else can sleep. Mine does the same for the stuff I ship.

I'm a Year 2 student in Nepal. My flagship, DeadlineDai, runs on a free tier that sleeps when nobody visits. My CI can go red while I'm in class. Deadlines close in timezones I have to convert at midnight. I can't watch all of that, and honestly I shouldn't have to.

So Chowkidar runs a pass every 15 minutes through the night. Each pass checks my live site's health, my latest GitHub Actions run, whether my README still tells people to run scripts that exist, and which opportunities close within a week. Two agents on Omega read that evidence. The inspector writes plain notes on what's broken. The reviewer checks those notes against the same evidence, because a small local model will happily invent a cause if you let it.

In the morning I get one report. Findings from the checks first, agent opinions second, clearly separated. If a number in the report is wrong, I want to know. Same rule as my football predictions.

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

That runs passes for 6 hours (`SHIFT_HOURS` to change, `PASS_EVERY_MIN` for the gap). Logs land in `runs/`, one JSON line per event, one Markdown report per pass.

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
- A 3B local model writes okay notes and sometimes wrong ones. That's why the reviewer exists and why findings never come from the model.
- GitHub checks use the public API, so private repos aren't covered yet.
- It watches my stuff, hardcoded in `src/shift.mjs`. Making it configurable for other people is next, if it survives its first real nights.

## How it was built

## The overnight shift, for real

22 Dec 9:27 pm to 23 Dec 3:27 am Nepal time, unattended on my laptop: 24 passes, 0 failed, 2 passes caught problems (Render cold-start timeouts around 11:12 pm, recovered by the next pass), 0 unknowns. Full summary in runs/shift-summary.md, with the problem pass and the final pass committed alongside it. Nothing was touched up after the fact.

Built during WeMakeDevs Night Shift (17-23 Dec 2026). Omega runs the two agents on a local Ollama model (qwen2.5:3b, CPU only — my GPU refused). Tirion sessions on my laptop made real commits here, including the SonarQube fix. AI assistance was used and I'm not hiding that. The checks, the checkpoint design, and the opinions in this README are mine to defend.
