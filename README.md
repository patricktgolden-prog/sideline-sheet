# Sideline Sheet

Sideline Sheet turns a youth sports league's registration export into one-page coach sheets: allergies, medical notes, emergency contacts, and who may (and may not) pick each child up. A private AI on NEAR AI Cloud reads the messy notes parents write. The league office checks anything unclear, then approves each sheet before any coach sees it.

**Live demo:** https://sideline-sheet.vercel.app (the demo asks for an access code; contact Patrick Golden for one)

Patrick Golden built Sideline Sheet for the NEAR Private AI Hackathon in New York, November 2026.

## The problem

Volunteers coach other people's kids. The details that keep those kids safe ("peanuts, maybe tree nuts too?? epi in front pocket of backpack", "Please do NOT release him to his father, custody order pending") sit in free text boxes, often in the wrong column or another language. Leagues want AI to sort these notes, but they can't paste children's medical and custody details into an ordinary AI tool.

## How it works

1. **The office opens a registration CSV.** The browser reads the file and drops home address, insurance ID, and fee waiver right away. Those fields never leave the computer.
2. **Each child's notes go to a private AI.** The page sends one child at a time to `/api/analyze`, a small server function that forwards the notes to NEAR AI Cloud and returns the answer. The function stores nothing and never logs child details.
3. **NEAR AI Cloud runs the model inside sealed hardware** (Intel TDX plus NVIDIA confidential GPUs), so the people who run the servers can't read the notes.
4. **The office reviews.** Every item the AI flags shows the parent's exact words. The office types what the family said, and the coach sheet updates on the spot.
5. **Outputs:** printable coach sheets (approved children only) and an updated CSV with the office's answers, ready to bring back into the league's own system.

The browser saves progress for 30 days, so an office can finish over several days. A downloadable progress file works as a backup or a way to move to another computer.

## Try it (do X, see Y)

1. Open the site. **See:** an empty page. Nothing loads until you choose a file or the sample.
2. Enter the access code if the page asks. **See:** "Unlocked."
3. Click **Try it with sample data**. **See:** 12 made-up kids, checked in about 20 to 60 seconds.
4. Open **Mateo Rivas**. **See:** the AI read a Spanish note ("Solo su mamá o su abuela.") and flagged "Get his grandmother's name."
5. Type `Elena Rivas, 555-0140` and click **Save**. **See:** a new pickup line marked "Confirmed by office" in "What the coach sees."
6. Open **Mason Whitfield**. **See:** the AI turned a custody note from the medical column into a red "May NOT pick up" line.
7. Approve every child, then click **Print coach sheets** or **Download updated CSV**.
8. Reload the page. **See:** it stays empty but offers "Pick up where you left off."

## What you need

* **Node 20 or newer.** The app uses no packages, so you never run `npm install`.
* **A NEAR AI Cloud API key** from [cloud.near.ai](https://cloud.near.ai).

## Run it on your own computer

```
cp .env.example .env      # then put your NEAR AI Cloud key in .env
node server.js            # open http://localhost:8787
```

On a Mac you can also double-click **Start Sideline Sheet.command**. It stops anything already using port 8787 and starts the server. Close the Terminal window to stop it.

## Settings (environment variables)

| Variable | Required | What it does |
| --- | --- | --- |
| `NEAR_API_KEY` | Yes | Your NEAR AI Cloud key. It stays on the server and never reaches the browser. |
| `ACCESS_CODE` | Recommended | Anyone running checks must enter this code. It protects your NEAR credits on a public site. |
| `NEAR_MODEL` | No | Defaults to `Qwen/Qwen3.6-35B-A3B-FP8`. Use only models NEAR lists as running in a TEE. |
| `NEAR_BASE_URL` | No | Defaults to `https://cloud-api.near.ai/v1`. |

For local runs, put these in `.env`. On Vercel, add them under Project Settings → Environment Variables. Never commit `.env`; the `.gitignore` already blocks it.

## Deploy to Vercel

The live demo already runs from this repository: every push to `main` redeploys https://sideline-sheet.vercel.app on its own. To host your own copy, use one of these options.

**Option A: from GitHub**

1. On vercel.com, click **Add New → Project** and import this repository.
2. Set Framework Preset to **Other**. Leave the root directory and build settings alone; `vercel.json` already points Vercel at the `public` folder and the `api` functions.
3. Add `NEAR_API_KEY` and `ACCESS_CODE` under Environment Variables.
4. Click **Deploy**. Every later push to `main` redeploys the site.

**Option B: from a Mac, without GitHub**

1. Put your key in `.env` and your chosen access code in a file called `.deploy-access-code.txt` (git ignores both).
2. Double-click **Deploy to Vercel.command**. It signs you in to Vercel, links a project called `sideline-sheet`, saves the key and code on Vercel, and publishes the site.

## API

Both endpoints read the access code from an `x-access-code` header.

| Endpoint | What it does |
| --- | --- |
| `GET /api/status` | Reports whether the server has a NEAR key, whether it needs an access code, whether the code you sent works, and `safetyRules`: a self-check that runs the code safety rules (below) on made-up children and lists any that fail. |
| `POST /api/analyze` | Takes one child's notes and returns the AI's structured reading and flags. Returns 401 for a wrong or missing code. |

## Code safety rules

The AI does most of the reading, but a few checks run in plain code after every answer, because the AI doesn't follow its instructions every time:

* **Unnamed pickup people.** If the AI lists someone like "grandma", "our neighbor", or "su tía" as allowed to pick up a child with no real name, the app flags "Get grandma's full name and phone number." If the AI already asked only for a phone number, the app upgrades that flag instead of adding a second one.
* **Empty pickup list.** If the family wrote pickup notes but the AI lists nobody, the app flags it, so a coach sheet never shows no one allowed to take the child home.
* **Blank fields.** A blank medical or pickup field always gets a flag and never quietly becomes "none."

No sheet prints until the office answers every flag. `GET /api/status` runs these rules on made-up children so you can confirm they work on the live site.

## Files

| Path | What it is |
| --- | --- |
| `public/index.html` | The whole office app: CSV reading, review screen, saving, printing, CSV export |
| `api/analyze.js`, `api/status.js` | Vercel functions |
| `lib/analyze.js` | The only code that talks to NEAR AI Cloud |
| `prompt.md` | The instructions the AI follows (edit it to change wording) |
| `server.js` | Local test server that mirrors the Vercel setup |
| `vercel.json` | Tells Vercel where the site and functions live |
| `public/samples/` | Made-up registration files for testing (no real children) |
| `.env.example` | Template for your local `.env` |
| `Start Sideline Sheet.command` | Mac launcher for the local server |
| `Deploy to Vercel.command` | Mac launcher that deploys to Vercel |

## CSV format

The app expects one row per child with these columns: `child name`, `age`, `team`, `coach`, `allergies and medical notes`, `emergency contacts`, `pickup notes`, `home address`, `insurance ID`, `fee waiver`. The last three never leave the browser. See `public/samples/test-registration.csv` for an example.

## What this does not protect

* The site and its server function run on Vercel, outside the sealed hardware. They pass notes along without storing them, but you trust that code and Vercel's infrastructure.
* The AI still sees children's full names.
* AI can miss things. The office review step exists for that reason, and no sheet prints until a person approves it.
* Saved progress sits unencrypted in the browser on that computer. Use "Clear all data" on shared computers.
* The app doesn't yet check NEAR's attestation proof. It relies on NEAR's TEE models; verifying the per-chat signature is the next step.

## Built with

OpenCode, Claude, and NEAR AI Cloud (Qwen 3.6 35B, private TEE model). Plain HTML and Node, no libraries.

## License

MIT. See `LICENSE`.
