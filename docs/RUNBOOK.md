# RUNBOOK — running meAsAgent end to end

How to start the whole thing, and how a conversation actually travels through it.
`../README.md` is setup and architecture; `../CLAUDE.md` is conventions; this file is
"I have not touched this in three weeks, how do I run it and explain it".

---

## Run it

```bash
bun run stack
```

That is the whole thing. It starts MongoDB, the api and the web app **in the
right order**, waits for each one, and tears down what it started on `Ctrl-C`.

```bash
bun run db:stop            # stack leaves Mongo running on purpose
tail -f .dev/*.log         # live logs for every service
```

---

## What is running

| Process | Port | What it is |
|---|---|---|
| MongoDB | 27018 | project-local, data in `.mongo/` — not your machine-wide mongod |
| api | 3010 | Fastify on Bun: persona, history, persistence, the model |
| web | 3000 | Next.js chat UI |
| admin *(optional)* | 3020 | `bun run dev:admin` — not started by `stack`; only needed to review avatars |

```
mongo ──► api ──► (wait for /health) ──► web
```

---

## Flow 1 — a typed message

```
browser ──POST /v1/chats (SSE)──► api ──► Bedrock
                                   │
                                   ├─► MongoDB   (thread + both messages)
                                   └─► Kokoro/HF (spoken reply)
```

1. The browser POSTs to `/v1/chats` with the text, the `avatarId` of the page it
   is on, and who it is: a session token if signed in, an `x-device-id` header if
   not.
2. The api loads that avatar and its owner (a paused avatar is a 409), finds the
   thread by caller **and** avatar or creates one, then writes **both** messages up front:
   the user's, and an empty assistant message with status `resolving`. Writing
   the reply's id before the model has said anything is what lets the UI keep a
   half-finished reply if the turn is stopped.
3. It builds the persona system prompt from the avatar document
   (`lib/chat/persona.ts` — the owner's notes in labelled sections, then what
   this avatar remembers about this visitor inside `<visitor_memory>`, the api's
   rules last), loads recent history from Mongo, and streams from Bedrock.
   Memory is read only for a signed-in visitor who has accepted the terms, and
   if reading it fails the turn goes ahead without it.
4. The response is **Server-Sent Events**, but read with a plain `fetch` reader,
   not `EventSource` — the request needs a POST body and a custom header, and
   `EventSource` can send neither. Event shapes live in `shared/src/stream.ts`:

   ```
   turn_started → delta → delta → … → turn_completed
                    ↑
              audio_delta spans interleaved, closed by audio_done
   ```
5. Sentences are sent to text-to-speech as they complete, so the avatar starts
   speaking before the answer has finished generating. **A failing voice never
   fails a turn** — every failure path downgrades to `voice_unavailable` and the
   text still arrives.
6. Once the reply is stored, the api notes the turn for memory
   (`handlers/chats/turn-memory.ts`): the visitor's `relationship` with this
   avatar is marked due for summarising once the conversation goes quiet, and any
   reminder scheduled for them is cancelled, because they are here.
7. In the browser, every one of those events lands in a single reducer
   (`state/conversation-reducer.ts`). One reducer, not several `useState`s, so
   nothing can disagree about the same turn.

---

## Flow 2 — between conversations

Nothing is summarised during a turn. A timer inside the api
(`plugins/background-jobs.ts`, every `MA_JOB_INTERVAL_SECONDS`) runs two passes,
and each piece of work is claimed with a lease on the `relationships` document
first, so any number of api instances can run them without doing anything twice.

```
memory pass    relationships where memoryDueAt has passed (the conversation went quiet)
                 ├─ visitor has not accepted the terms → nothing, cleared
                 ├─ daily budget spent (20 per visitor) → tried again tomorrow
                 └─ unread messages → memory writer (MEMORY_MODEL) → memory stored,
                    messages marked memorizedAt; open threads schedule a reminder
reminder pass  relationships where reminderDueAt has passed (away 24h with open threads)
                 ├─ came back since, or avatar paused → rescheduled or cleared
                 └─ the avatar writes one follow-up in its own persona → returnReminders
```

The visitor's next visit to that avatar calls `POST /v1/reminders/return`, which
claims the reminder atomically and adds it to their latest conversation as a
message tagged "While you were away". A reminder not delivered within 14 days
lapses.

A failing writer stores nothing and marks nothing read; the relationship is tried
again after another quiet period. The failure is only in the log:

```
Memory pass failed for a relationship; it will be retried
Return reminder failed for a relationship; it will be retried
```

A third pass runs after those two, **only when `MA_RESEND_API_KEY` and
`MA_EMAIL_FROM` are set**:

```
weekly summary pass
  open         every avatar whose owner has the email on and accepted the terms:
               Monday 09:00 in their zone has passed, less than 24h ago → weeklySummaries doc
  summarizing  the week's visitors (findAvatarVisitors, busiest 20)
                 ├─ nobody talked → skipped
                 └─ one MEMORY_MODEL call per visitor, stored as each lands
  sending      re-check the owner still wants it → Resend (idempotency key = doc id)
                 └─ sent: per-visitor text dropped, "needs you" flags kept
```

To see where a week stands, look at `weeklySummaries` in Compass: `status`,
`attempts`, `nextAttemptAt` and `lastError`. The log says:

```
Weekly summary failed; it will be retried
Weekly summary failed for good
```

A week the api missed entirely (down for all of the 24 hours after it came due)
is skipped, not sent late.

---

## Troubleshooting

| Symptom | Cause |
|---|---|
| After signing in, an older conversation seems to be missing | it should not happen since claiming merges; conversations split before that fix stay split in the database (one per row in `threads` for the same `userId` + `avatarId`) |
| `/` shows no avatars | nothing is listed yet — approve one in the admin portal |
| An avatar page is a 404 | no avatar has that handle; handles are lowercase |
| Sending a message returns 409 | the avatar is paused |
| Admin sign-in says it is not configured | `MA_ADMIN_USERNAME` or `MA_ADMIN_PASSWORD_HASH` is empty in `api/.env` — or the api has not been restarted since you set them; `bun --watch` keeps the old environment |
| Admin sign-in says it is misconfigured | `MA_ADMIN_PASSWORD_HASH` is not the base64 value `bun run admin:hash-password` prints (a raw `$argon2…` hash is mangled by Bun's `.env` loading) |
| Admin sign-in says "too many attempts" | 5 tries in 15 minutes per address; restarting the api clears it locally |
| Reply arrives as text, no audio | `HF_TOKEN` missing or the TTS provider failed — by design the turn still succeeds |
| Web loads but every send fails | api down, or `NEXT_PUBLIC_API_BASE_URL` points somewhere else |
| The sign-in panel says it is not switched on | `NEXT_PUBLIC_GOOGLE_CLIENT_ID` is empty in `web/.env.local` |
| Sign-in returns 503 | `MA_GOOGLE_CLIENT_ID` or `MA_SESSION_SECRET` is empty in `api/.env` |
| Everyone is signed out at once | `MA_SESSION_SECRET` changed — every token signed with the old one is now invalid |
| An avatar never remembers anything | the visitor is anonymous or has not accepted the terms; or the conversation has not been quiet for `MA_MEMORY_QUIET_SECONDS` yet; or `BEDROCK_API_KEY` is empty, which stops the background passes entirely |
| `Memory pass failed for a relationship` | the memory writer errored or returned something other than the JSON memory — nothing was stored, it retries after a quiet period |
| `Memory budget spent for today` | that visitor has used 20 summaries today (`MEMORY_DAILY_SUMMARY_LIMIT`); it resumes after midnight UTC |
| No level beside the avatar's name | signed out, or the terms are not accepted — the level only shows while memory is on |
| Forgetting fails in the browser but works with `curl` | `DELETE` missing from the CORS methods in `api/plugins/cors.ts` |
