import { test } from 'node:test';
import assert from 'node:assert/strict';
import { NextRequest } from 'next/server';
import { authed, cronOk } from '../lib/auth';

function request(url = 'https://seatwatcher.test/api', headers: Record<string, string> = {}) {
  return new NextRequest(url, { headers });
}

test('edit-key auth fails closed and accepts only the configured key', () => {
  const previous = process.env.EDIT_KEY;
  try {
    delete process.env.EDIT_KEY;
    assert.equal(authed(request()), false);
    process.env.EDIT_KEY = 'edit-secret';
    assert.equal(authed(request()), false);
    assert.equal(authed(request(undefined, { 'x-edit-key': 'wrong' })), false);
    assert.equal(authed(request(undefined, { 'x-edit-key': 'edit-secret' })), true);
  } finally {
    if (previous === undefined) delete process.env.EDIT_KEY;
    else process.env.EDIT_KEY = previous;
  }
});

test('cron auth fails closed and accepts only the bearer header', () => {
  const previous = process.env.CRON_SECRET;
  try {
    delete process.env.CRON_SECRET;
    assert.equal(cronOk(request()), false);
    process.env.CRON_SECRET = 'cron-secret';
    assert.equal(cronOk(request()), false);
    assert.equal(cronOk(request('https://seatwatcher.test/api?key=cron-secret')), false); // never via query string
    assert.equal(cronOk(request(undefined, { authorization: 'Bearer cron-secret' })), true);
    assert.equal(cronOk(request(undefined, { authorization: 'Bearer wrong' })), false);
  } finally {
    if (previous === undefined) delete process.env.CRON_SECRET;
    else process.env.CRON_SECRET = previous;
  }
});
