import test from 'node:test';
import assert from 'node:assert/strict';
import {calendarChanges} from '../src/staff/calendar-changes.js';

const slots = [0, 1, 2].map(i => ({startsAt:new Date(Date.UTC(2026,11,3,15,i*30)).toISOString(),endsAt:new Date(Date.UTC(2026,11,3,15,(i+1)*30)).toISOString(),blocked:false}));
const booking = {reference:'patient',startsAt:slots[0].startsAt,endsAt:slots[1].endsAt};
const data = {closed:false,slots,blocks:[],bookings:[booking]};

test('calendar saves empty times directly and reviews only affected bookings', () => {
  assert.equal(calendarChanges(data,false,[]).changed,false);
  assert.equal(calendarChanges(data,false,[slots[2].startsAt]).affected.length,0);
  assert.equal(calendarChanges(data,false,[slots[1].startsAt]).affected.length,1);
  assert.equal(calendarChanges(data,true,[]).affected.length,1);
  assert.equal(calendarChanges({...data,bookings:[]},true,[]).affected.length,0);
});

test('calendar summaries distinguish blocks and releases without re-notifying existing conflicts', () => {
  const saved = {...data,slots:slots.map((s,i)=>({...s,blocked:i===0})),blocks:[slots[0]]};
  const changes = calendarChanges(saved,false,[slots[1].startsAt]);
  assert.equal(changes.newlyBlocked[0].startsAt,slots[1].startsAt);
  assert.equal(changes.released[0].startsAt,slots[0].startsAt);
  assert.equal(changes.affected.length,0);
  assert.equal(calendarChanges({...saved,closed:true},false,[]).affected.length,0);
});
