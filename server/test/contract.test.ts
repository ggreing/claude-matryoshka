import { describe, expect, it } from 'vitest';
import { changedNames, isContractFile, mentions, uses, withCallers } from '../src/contract.js';

describe('what changed in a shared file of the server', () => {
  it('names the types and functions whose definition changed or went away, not new ones', () => {
    const before = [
      "import { api } from './http';",
      "import type { Booking } from './contract';",
      '',
      "export const listBookings = () => api<Booking[]>('GET', '/api/bookings');",
      '// Makes one.',
      'export const createBooking = (b: NewBooking) =>',
      "  api<Booking>('POST', '/api/bookings', b);",
      'export async function cancel(id: number) {',
      "  return api('DELETE', `/api/bookings/${id}`);",
      '}',
    ].join('\n');
    const after = before
      .replace('// Makes one.', '// Makes a booking.')
      .replace("  api<Booking>('POST', '/api/bookings', b);", "  api<Booking>('POST',   '/api/bookings', b);")
      .replace('export async function cancel(id: number) {', 'export async function cancel(id: string) {')
      .concat("\nexport const listBreads = () => api('GET', '/api/breads');");
    expect(changedNames('src/api/client.ts', before, after)).toEqual(['cancel']);
    expect(changedNames('src/api/client.ts', before, after.replace(/export const listBookings[^\n]*\n/, ''))).toEqual(['listBookings', 'cancel']);
    // Written for the first time.
    expect(changedNames('src/api/client.ts', '', after)).toEqual([]);
  });

  it('names the tables whose columns changed', () => {
    const before = 'CREATE TABLE IF NOT EXISTS breads (\n  id INTEGER PRIMARY KEY,\n  name TEXT NOT NULL\n);\n-- who booked\nCREATE TABLE bookings (id INTEGER PRIMARY KEY, name TEXT);\n';
    const after = before.replace('-- who booked', '-- the bookings').replace('name TEXT);', 'name TEXT, phone TEXT);').replace('  name TEXT NOT NULL', '  name   TEXT   NOT NULL');
    expect(changedNames('backend/schema.sql', before, after)).toEqual(['bookings']);
  });

  it('adds the client functions that take or give back a changed type', () => {
    const client = [
      "import type { Booking, NewBooking } from './contract';",
      "export const listBookings = () => api<Booking[]>('GET', '/api/bookings');",
      'export const createBooking = (b: NewBooking) =>',
      "  api<Booking>('POST', '/api/bookings', b);",
      "export const health = () => api('GET', '/api/health');",
    ].join('\n');
    // The import line names both types, and is no function of its own.
    expect(withCallers(['NewBooking'], client)).toEqual(['NewBooking', 'createBooking']);
    expect(withCallers(['Booking'], client)).toEqual(['Booking', 'listBookings', 'createBooking']);
    expect(withCallers([], client)).toEqual([]);
    expect(withCallers(['Booking'], '')).toEqual(['Booking']);
  });

  it('finds a use in the code, not in an import path or a comment', () => {
    expect(uses("import type { SubmitStatus } from '../screens/Booking';\nexport const x = 1;\n", 'Booking')).toBe(false);
    expect(uses("import './Booking.css';\n// one Booking per row\n/* Booking */\n", 'Booking')).toBe(false);
    expect(uses("import type { Booking } from '../api/contract';\n", 'Booking')).toBe(true);
    expect(uses("const url = 'https://example.com';\nconst b: Booking = load();\n", 'Booking')).toBe(true);
    expect(uses("await createBooking(draft); // send it\n", 'createBooking')).toBe(true);
  });

  it('finds a name as a word of its own', () => {
    expect(mentions('import type { Booking } from', 'Booking')).toBe(true);
    expect(mentions('const x: Booking[] = []', 'Booking')).toBe(true);
    expect(mentions('BookingForm and NewBooking', 'Booking')).toBe(false);
    expect(mentions('SELECT * FROM bookings', 'bookings')).toBe(true);
    expect(mentions('$listBookings', 'listBookings')).toBe(false);
  });

  it('watches the types, the client functions and the tables', () => {
    expect(['src/api/contract.ts', 'src/api/client.ts', 'backend/schema.sql'].every(isContractFile)).toBe(true);
    expect(['src/api/http.ts', 'backend/main.ts', 'backend/routes/bookings.ts'].some(isContractFile)).toBe(false);
  });
});
