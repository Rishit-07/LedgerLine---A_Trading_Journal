import { readFile } from 'node:fs/promises';

// These tests build isolated chat schemas rather than using the production
// database. Apply the real Events migration because direct chats join RSVP data.
export async function applyChatEventSchema(query) {
  await query('CREATE TABLE clubs (id uuid PRIMARY KEY)');
  await query(await readFile(new URL('../../../database/migrations/094_events.sql', import.meta.url), 'utf8'));
}
