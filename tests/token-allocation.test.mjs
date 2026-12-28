import assert from 'node:assert/strict';
import { execFile, spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { createInterface } from 'node:readline';
import test from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { promisify } from 'node:util';

const exec = promisify(execFile);
const database = new URL(
  process.env.QUEUEWISE_TEST_DATABASE_URL ?? 'postgresql://postgres:postgres@127.0.0.1:54322/postgres'
);
assert.ok(
  ['postgres:', 'postgresql:'].includes(database.protocol) &&
    ['localhost', '127.0.0.1', '[::1]'].includes(database.hostname) &&
    !database.search && !database.hash,
  'Use a disposable local PostgreSQL database with the QueueWise migrations applied.'
);

const psql = ['--no-psqlrc', '--quiet', '--no-align', '--tuples-only',
  '--set=ON_ERROR_STOP=1', '--dbname', database.href];

async function query(sql, applicationName = 'queuewise-test') {
  const { stdout } = await exec('psql', [...psql, '-c', sql], {
    env: { ...process.env, PGAPPNAME: applicationName, PGCONNECT_TIMEOUT: '5' },
    timeout: 12_000,
  });
  return stdout.trim();
}

function asUser(id, statement) {
  return `set local role authenticated;
    set local "request.jwt.claim.sub" = '${id}';
    set local statement_timeout = '8s';
    ${statement}`;
}

test('an online booking and an overlapping walk-in receive distinct tokens', async () => {
  const business = randomUUID();
  const session = randomUUID();
  const customer = randomUUID();
  const receptionist = randomUUID();
  const walkInApp = `queuewise-walk-in-${session}`;

  await query(`
    insert into auth.users (id, raw_user_meta_data)
      values ('${customer}', '{}'), ('${receptionist}', '{}');
    insert into public.clinics (id, name, address)
      values ('${business}', 'Test service desk', 'Fictional address');
    insert into public.staff_members (clinic_id, user_id, role)
      values ('${business}', '${receptionist}', 'receptionist');
    insert into public.clinic_schedules
      (id, clinic_id, doctor_name, service_date, opens_at, closes_at)
      values ('${session}', '${business}', 'Test service',
        (now() at time zone 'Asia/Kolkata')::date, '00:00', '23:59');
  `);

  const online = spawn('psql', psql, { stdio: ['pipe', 'pipe', 'pipe'] });
  // A failed client can close stdin before the release command reaches it.
  online.stdin.on('error', () => {});
  const onlineOutput = createInterface({ input: online.stdout });
  let onlineError = '';
  online.stderr.setEncoding('utf8').on('data', (chunk) => { onlineError += chunk; });
  const onlineClosed = new Promise((resolve) => {
    online.on('error', (error) => { onlineError += error.message; });
    online.once('close', resolve);
  });

  let walkIn;
  try {
    online.stdin.write(`begin;\n${asUser(customer, `
      select token_number from public.book_queue_token(
        '${business}', '${session}', 'Online customer', '0000000000');
    `)}\n`);
    const outcome = await Promise.race([
      onlineOutput[Symbol.asyncIterator]().next(),
      delay(5_000, undefined, { ref: false }),
    ]);
    assert.equal(outcome?.value, '1', onlineError || 'The online booking did not get token 1.');

    // Keep the first booking uncommitted until PostgreSQL reports lock contention.
    walkIn = query(`begin; ${asUser(receptionist, `
      select token_number from public.add_walk_in(
        '${business}', '${session}', 'Walk-in customer', '0000000000');
    `)} commit;`, walkInApp);
    walkIn.catch(() => {});

    let waiting;
    const deadline = Date.now() + 5_000;
    do {
      waiting = await query(`
        select exists (select 1 from pg_stat_activity
          where application_name = '${walkInApp}' and wait_event_type = 'Lock');
      `);
      if (waiting !== 't') await delay(25);
    } while (waiting !== 't' && Date.now() < deadline);
    assert.equal(waiting, 't', 'The walk-in did not overlap the online booking transaction.');

    online.stdin.end('commit;\n');
    assert.equal(await onlineClosed, 0, onlineError);
    assert.equal(await walkIn, '2');
    assert.equal(await query(`
      select source || ':' || token_number || ':' || (patient_id is not null)
        from public.appointments
        where schedule_id = '${session}' order by token_number;
    `), 'online:1:true\nwalk_in:2:false');
    assert.equal(await query(`
      select last_token from public.clinic_schedules where id = '${session}';
    `), '2');
  } finally {
    online.stdin.end();
    await onlineClosed;
    await walkIn?.catch(() => {});
    await query(`
      delete from public.clinics where id = '${business}';
      delete from auth.users where id in ('${customer}', '${receptionist}');
    `);
  }
});
