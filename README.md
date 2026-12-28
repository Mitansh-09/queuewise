# QueueWise

QueueWise is an appointment and walk-in queue manager for local service businesses. Customers can reserve a token and follow their place in line while teams manage bookings and walk-ins in one shared queue.

## 60-second walkthrough

1. **0–20s · Read the customer view.** Open [the live app](https://queuewise-xi.vercel.app/) and look at the **Sample queue**. It shows which token is being served, your token, the number of people ahead, and your estimated wait.
2. **20–40s · Find the customer entry point.** Select **Find a queue** to see where customers join an available service session and track their tokens. The public preview may have no active sessions.
3. **40–60s · Find the staff side.** Select **Business workspace** to reach the sign-in screen. For a look at the workflow without signing in, open the [recorded demo](https://drive.google.com/drive/folders/1eIcJpSozTgCMrQA-A-sks5p-YOIy99k4?usp=drive_link). Staff use one queue to check in online bookings and walk-ins and call the next token.

**What I built.** I built the customer tracking view and staff queue view. Supabase Realtime keeps both views current as staff check people in and advance the queue.

**Technical decision.** I used a PostgreSQL row lock on each service session when allocating a token. That lets the database update the session’s counter one request at a time, so simultaneous online bookings and walk-ins cannot receive the same number.

[Concurrent token allocation test](tests/token-allocation.test.mjs)

### Same queue, two views

**Customer joins.** After booking the Interview session, the customer sees token **1** marked **Waiting**.

![Customer portal showing token 1 waiting in the Interview queue](docs/screenshots/customer-token.jpg)

**Staff checks in the same token.** In the Interview queue, staff mark token **1** as **Arrived**. It is ready to be called next.

![Staff workspace showing token 1 marked Arrived in the same Interview queue](docs/screenshots/staff-check-in.jpg)

## Problem Statement

Small service teams often handle appointments and walk-ins at the same time. Customers may not know how long they will wait, and staff can end up coordinating the line manually. QueueWise gives both sides a shared view of the queue and clear actions for moving it forward.

## Target Users

- Customers who need to visit a local service and want to follow their queue.
- Owners and staff at clinics, college offices, salons, repair shops, and similar businesses.
- Front-desk teams that coordinate appointments and walk-ins.

## Solution

Each business publishes its service sessions, hours, capacity, and typical service time. Customers join an available queue online or arrive as a walk-in. QueueWise assigns tokens, shows queue position and an estimated wait, and gives staff tools to check people in, call the next token, and record completed or missed visits.

## Key Features

- Business owners can create a workspace and select a business type.
- Business administrators can add team members and publish service listings and sessions.
- Customers can find a service, reserve a token, and follow their place in the queue.
- Online bookings and walk-ins receive tokens in the same queue.
- Staff can check in arrivals, call the next token, finish service, skip or mark missed turns, and manage booking availability.
- Customers can cancel or reschedule eligible tokens.
- Queue status updates in real time, with an estimated wait based on service time and people ahead.
- Business administrators can review daily booking, arrival, completion, and wait figures.
- Light and dark themes are available, with the selected theme saved in the browser.

## Tech Stack

- Next.js 16, React 19, and TypeScript
- Supabase Auth, PostgreSQL, Realtime, and Row Level Security
- CSS for responsive layouts and themes
- Vercel for application hosting

## Architecture

The Next.js application provides the customer, business, and directory screens. The browser uses the Supabase publishable key. Supabase Auth handles sign-in; PostgreSQL stores business and queue data; authenticated database functions handle operations that need permission checks and consistent token ordering. Row Level Security scopes customer data to its owner and business data to assigned staff. Supabase Realtime keeps queue views current.

```text
Customer / Business browser
           ↓
     Next.js on Vercel
           ↓
       Supabase Auth
           ↓
PostgreSQL + RLS + queue functions
           ↓
   Supabase Realtime updates
           ↓
     Refreshed queue views
```

Some database tables and functions retain clinic-oriented names from the original schema. Business types and customer-facing screens support multiple kinds of local services.

## Local Setup

### 1. Install dependencies

```bash
npm install
```

### 2. Configure Supabase

Create a Supabase project and enable email and password authentication. Set the local Site URL to `http://localhost:3000` and allow it in the authentication Redirect URLs.

Apply the SQL files in `supabase/migrations/` in filename order. They create the schema, access policies, queue functions, indexes, service directory, business types, and self-service business registration.

### 3. Configure environment variables

Copy `.env.example` to `.env.local` and enter your Supabase project URL and publishable key. See [Environment Variables](#environment-variables) below.

### 4. Run the application

```bash
npm run dev
```

Open [http://localhost:3000](http://localhost:3000).

### 5. Create your first business

Register and sign in, open the business workspace, and create a business with its name, type, and address. The creator becomes its first administrator. Add team accounts, publish service listings, then create service sessions with dates, hours, capacity, service-time estimates, and optional prices.

## Test duplicate token allocation

[Passing GitHub Actions run](https://github.com/Mitansh-09/queuewise/actions/runs/52331222107) · [Current CI status](https://github.com/Mitansh-09/queuewise/actions/workflows/tests.yml)

Run this against a disposable local Supabase database with the migrations applied. The test requires Node.js and `psql` on your PATH. It defaults to the standard local Supabase database URL. Set `QUEUEWISE_TEST_DATABASE_URL` if your local database uses a different port or credentials.

```sh
node --test tests/token-allocation.test.mjs
```

The test keeps the online booking transaction open until the walk-in is waiting on its lock. It then checks that both bookings complete with different tokens in the same session and that the counter reaches 2.

## Environment Variables

| Variable | Purpose | Example |
| --- | --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL` | URL of the Supabase project | `https://your-project-ref.supabase.co` |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Browser-safe Supabase publishable key | `sb_publishable_your_key` |

Keep real credentials in `.env.local` or the hosting provider's environment settings. Never expose or commit a Supabase secret or service-role key.

## Deployment

- **Live application:** [queuewise-xi.vercel.app](https://queuewise-xi.vercel.app/)
- **Source code:** [github.com/Mitansh-09/queuewise](https://github.com/Mitansh-09/queuewise)

The project is hosted on Vercel and uses Supabase for authentication, database, and realtime updates. To deploy your own copy, import the GitHub repository into Vercel, add the two environment variables above, deploy the app, then set the deployed URL as the Supabase Site URL and add it to Redirect URLs. Pushes to `main` trigger a new Vercel deployment for the connected project.

## Security and Limits

- Row Level Security is enabled on public tables.
- Customers can read their own tokens and queue status. Staff can read queue data for businesses they belong to.
- Booking, walk-in registration, status changes, session setup, and business setup use database functions that check the signed-in user's permissions.
- Token allocation locks a schedule before incrementing its counter, preventing duplicate token numbers.
- Queue estimates are indicative and may change as service times vary or staff adjust the order.
- QueueWise has not had an independent privacy or security review. Do not use it with sensitive real customer data.
