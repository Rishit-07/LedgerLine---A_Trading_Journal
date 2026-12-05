const time = (value) => value ? new Date(value).getTime() : NaN;

export function mentorWeek(cohort, now = Date.now()) {
  const reviews = cohort.assignments.flatMap(assignment => assignment.submissions
    .filter(submission => submission.status === 'submitted')
    .map(submission => ({ assignment, submission })));
  reviews.sort((a, b) => (time(a.submission.submitted_at) || 0) - (time(b.submission.submitted_at) || 0));
  const nextSession = cohort.sessions.filter(session => time(session.starts_at) >= now)
    .sort((a, b) => time(a.starts_at) - time(b.starts_at))[0];
  return { reviews, nextSession };
}

export function studentNext(feed) {
  const nextAssignment = feed.assignments.filter(assignment => !assignment.status)
    .sort((a, b) => (time(a.due_at) || Infinity) - (time(b.due_at) || Infinity))[0];
  return { nextAssignment, latestFeedback: feed.feedback[0] };
}

export function groupResources(resources) {
  const folders = new Map();
  for (const resource of resources) {
    if (!folders.has(resource.folder)) folders.set(resource.folder, []);
    folders.get(resource.folder).push(resource);
  }
  return folders;
}

// Focus the actual control or content, rather than only scrolling it into view.
export function focusTarget(target) {
  if (!target?.isConnected) return;
  if (!target.matches('button, input, textarea, select, summary, a[href], [tabindex]')) target.tabIndex = -1;
  target.focus();
}
