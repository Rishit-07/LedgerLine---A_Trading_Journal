// Validate before formatting Date objects or touching the network.
export function eventFormProblems(input) {
  const out = {};
  if (!input.title.replace(/[<>]/g, '').trim()) out.title = 'Give the event a name.';
  if (!Number.isFinite(+input.starts)) out.startsAt = 'Choose a start date and time.';
  if (!Number.isFinite(+input.ends)) out.endsAt = 'Choose an end date and time.';
  else if (input.ends <= input.starts) out.endsAt = 'End time must be after the start.';
  else if (input.ends - input.starts > 14 * 864e5) out.endsAt = 'An event can run for up to 14 days.';
  if (input.format === 'in_person' && !input.city) out.cityKey = 'Choose a city.';
  if (input.venuePublic && !input.venuePin && !input.venue.replace(/[<>]/g, '').trim()) out.venue = 'Add a map pin or the address you want to show.';
  if (input.format === 'online' && input.meeting && !/^https:\/\/[^\s]{3,}$/i.test(input.meeting)) out.meetingUrl = 'Enter a link starting with https://.';
  if (input.capacityBad || (input.capacity !== '' && (!Number.isInteger(Number(input.capacity)) || Number(input.capacity) < 1 || Number(input.capacity) > 10000))) out.capacity = 'Enter a whole number from 1 to 10,000.';
  if (input.visibility === 'club' && !input.hostClub) out.visibility = 'Choose a club as the host.';
  for (const [i, q] of input.questions.entries()) {
    if (!q.label.replace(/[<>]/g, '').trim()) out[`q${i}-label`] = 'Enter a question.';
    if (q.type === 'choice' && new Set(q.options.map((o) => o.replace(/[<>]/g, '').trim().slice(0, 80)).filter(Boolean)).size < 2) {
      out[`q${i}-options`] = 'Enter at least two different options.';
    }
  }
  if (input.coverProblem) out.coverImage = input.coverProblem;
  return out;
}
