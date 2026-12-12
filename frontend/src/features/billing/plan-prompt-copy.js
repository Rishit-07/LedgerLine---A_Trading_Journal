// Each statement has its own headline and Ledger line. Plan facts stay in the feature registry.
const statements = {
 import: `Sync trades from MT5.|Nice import. Want MT5 to take the next shift?
Put the export button on leave.|It has worked enough overtime.
From terminal to journal.|One less file named final-final.
Give CSV the afternoon off.|It earned it after that import.
Let MT5 handle the commute.|Your trades already know the way.
Keep the trades. Lose a step.|No need to carry the same numbers twice.
The handoff can happen itself.|You already did the actual trading.
Retire the downloads detour.|I have seen what lives in that folder.
A shorter trip to the journal.|The exciting part was never the upload.
Let the trades find their way.|No clipboard required.
Less admin after the bell.|Close the terminal, not another upload dialog.
Trade logged. Routine optional.|That was the hard part, right?
Outsource the file shuffle.|Not to the guy wearing sunglasses.
A cleaner close of session.|The last candle needn’t end in a file picker.
Give the journal a direct line.|MT5 can call it without a CSV in the middle.
Skip the file round trip.|I won’t miss the layover.
Keep Monday’s trades moving.|Monday already has enough steps.
A filing cabinet with less filing.|I refuse to learn where you keep Downloads.
Put the upload on autopilot.|Your trade decisions stay very much yours.
The terminal can do the paperwork.|Tell it I said thanks.`,
 review: `See the trade again.|Good review. The chart remembers the rest.
Rewind to the entry.|What was obvious before you knew the ending?
Give the first candle another look.|It didn’t know what the last candle would do.
Review the trade, not the outcome.|A green number isn’t the whole story.
Your chart has the receipts.|And they’re the useful kind.
Look back without looking ahead.|The next candle can wait a second.
Check the exit frame.|See where the plan stopped and the trade kept going.
Put the entry back on screen.|Memory likes to clean up the rough edges.
Run the setup twice.|Only one of those runs has to cost anything.
Find the decision point.|It’s usually quieter than the finish.
Play it from the start.|The middle makes more sense that way.
Look at what you actually saw.|Knowing the ending changes the chart.
Reopen the tape, not the trade.|No revenge orders required.
Give the stop a second look.|Was that the plan or just the price?
Trace the trade on the chart.|The order history only tells half of it.
Watch the trade before judging it.|The replay deserves a fair hearing.
Get back to the setup.|The final P&L can stay offstage for a minute.
See the candles in order.|The market didn’t send spoilers.
Review the messy middle.|That’s where most of the choices happened.
Another pass through the entry.|I promise not to say I told you so.`,
 mistake: `Spot the repeat mistakes.|One tag today beats another guess tomorrow.
Give that habit a name.|Otherwise it keeps introducing itself as bad luck.
Spot the usual suspect.|Check the tags before blaming the market.
Log the early exit.|Tomorrow’s you might want an explanation.
The repeat belongs in the journal.|Once is a story. Twice deserves a tag.
Label the thing you can change.|The market doesn’t read our notes.
Add context to the red trade.|A loss and a mistake aren’t the same thing.
Tag what happened, not who you are.|One entry isn’t a personality test.
Find the recurring guest.|Some habits RSVP to every session.
Turn a hunch into a tag.|Make it easier to find next Friday.
Mark where you changed the plan.|One line is plenty.
Make the miss searchable.|Future you has no time for detective work.
Look twice at the same slip.|Especially if it has a different ticker.
Write down the late entry.|The chart cannot tell us why you jumped.
Tag the exit you didn’t plan.|That’s more useful than calling it a weird day.
A journal for the plot twists.|We’re tracking decisions, not judging them.
Give the rough trades context.|They’re not all rough for the same reason.
Keep tabs on the same mistake.|It shouldn’t get to keep changing its name.
Catch the habit before it blends in.|Some patterns wear the same shades as me.
Keep the tag. Lose the guess.|The next review will be a little less fuzzy.`,
 coach: `Ask more of your journal.|Good question. The journal has more to say.
One question. Fewer tabs.|I counted six and stopped.
Ask about the trades you took.|Not the ones you wish you took.
Someone to read the notes.|Yes, even the ones typed in all caps.
Follow the first question.|That’s usually where the interesting one starts.
Ask what happened on Tuesday.|The journal remembers Tuesday better than I do.
Take the chart out of your head.|Start with the question you actually have.
Make room for the follow-up.|What happened next is a valid question.
Talk through the tough session.|The notes don’t mind being asked twice.
Bring the messy question.|You don’t have to clean it up first.
Ask where the plan changed.|That’s more useful than asking who jinxed it.
Try a narrower question.|One session is easier to talk about than a year.
Compare the two trades.|Same ticker doesn’t mean same setup.
Put the notes to work.|They did not sit there all week for nothing.
Ask the journal before guessing.|Your memory is allowed to take a break.
Something more specific than “why?”|Pick a trade and start there.
Check your first impression.|The journal makes a decent second opinion on your notes.
Leave room for another angle.|Being curious is cheaper than placing another order.
Keep asking good questions.|The sunglasses don’t make me the expert.
Less browsing. More reviewing.|The answer might already be in your own notes.`,
 report: `Review more than a week.|The week’s in the books. Want the longer view?
Give the month a look.|Monday doesn’t get to represent everybody.
Step back from the last trade.|It’s loud because it just happened.
Put the weeks next to each other.|See what survived the comparison.
A wider view of your journal.|Zooming out is free advice. Longer reports are Pro.
Review the month, not the mood.|The calendar has a better memory.
Let the notes add up.|They’re more useful in the same room.
Look past the good Friday.|It was good. It was also one day.
Read the stretch between sessions.|The interesting part might be what changed.
Give the month its own page.|It deserves more than a sticky note.
See which weeks felt different.|Then check whether the trades agree.
Revisit the month in order.|Your last session shouldn’t get top billing by default.
Turn a stack of weeks into a review.|The pile wasn’t doing much on its own.
Get some distance from the chart.|The daily numbers will still be there.
Make room for the longer story.|Not every pattern fits inside a week.
Check the month without the highlight reel.|Include the quiet sessions too.
Your weekly notes have company.|A month can put them in context.
See the habits between Mondays.|Some patterns don’t follow the calendar.
Stretch the review window.|Give the next session a little context.
From weekly summary to monthly review.|The title is longer. The tab hunt isn’t.`,
 'replay-review': `Review the trade while it’s fresh.|One more look, without placing one more trade.
Talk through that setup.|The chart is open. So is the question.
Check the notes against the entry.|Did you follow what you wrote down?
Read the trade like a case file.|No mystery music required.
Give the setup another interview.|Ask why it looked good at the time.
Review before the details fade.|I’ve already forgotten what I had for lunch.
Revisit the trigger.|What actually made you click?
Put the rules next to the replay.|One of those two should explain the other.
Separate the setup from the result.|The final number can wait outside.
Ask about the exit, too.|The last decision still counts.
What changed while you were in it?|It wasn’t necessarily the setup.
Check the trade you almost skipped.|That decision deserves a line in the journal.
Rewatch it with one question.|It’s easier than rewatching with sixteen.
Take the result off the witness stand.|It doesn’t know what you were thinking.
Inspect the decision, not the candle color.|Red and green leave a lot out.
The entry is worth a closer read.|Did it match your plan or just your timing?
Review what you could see then.|The last candle isn’t admissible evidence.
A second pass before the next trade.|The market will find things to do in the meantime.
Put the trade back in context.|The chart didn’t see your notes until now.
The review isn’t another order.|Just you, the setup, and a less crowded screen.`,
 habit: `Find one habit to work on.|Now you have one thing to change, not ten.
Pick the pattern that keeps returning.|It doesn’t need another guest appearance.
Take one thing into tomorrow.|You don’t need a binder full of resolutions.
See what the tags agree on.|They’ve been comparing notes.
Look for the step before the slip.|That’s often the part you can change.
Find the habit under the headlines.|Different ticker, suspiciously familiar choice.
Turn the tags into practice.|The journal is not just a storage unit.
One small thing to do differently.|A whole new trading personality sounds tiring.
Make the pattern easier to see.|Some habits are excellent at hiding in a busy week.
Check the repeat before changing the rules.|One weird trade doesn’t need a new playbook.
Pick a habit you can actually act on.|The market won’t take homework from us.
What kept showing up this week?|It could be quieter than the biggest loss.
Give the tags a closer read.|They might point to the same moment.
Practice the pause, not the prediction.|You have more say in the first one.
Look at the choices that repeat.|The tickers can take a day off.
Choose the small fix first.|Less chance of putting it off until Monday.
Read your past decisions side by side.|The pattern might finally introduce itself.
Find the thing worth practicing next.|You don’t need to give every habit equal airtime.
A review with one useful takeaway.|No need to leave with a shopping list.
Spot it once, practice it twice.|That sounds more useful than another lecture.`,
 renewal: `Your {plan} plan is ending.|A heads-up, not a countdown clock.
A note about your {plan} plan.|Nothing renews by itself. I checked twice.
Your {plan} expiry is coming up.|The plan has a date. Your journal isn’t going anywhere.
Check your {plan} end date.|The sunglasses are optional. The date is exact.
A quick {plan} renewal reminder.|No mystery charge waiting around the corner.
Your paid period is almost up.|The trades aren’t packing their bags.
Keep {plan} if it’s useful.|You get to decide if the tools earned their keep.
A date for your journal calendar.|It’s a reminder, not an invoice.
Your {plan} time is nearly up.|The end date is printed right below.
Here’s when {plan} ends.|Frankly, the date is doing most of the talking.
Before your {plan} period closes.|Your journal will still be right here.
Your {plan} tools have an end date.|If they’ve been useful, you can extend below.
A small note before expiry.|I resisted using a giant clock.
A heads-up for your {plan} plan.|As far as I know, shades are included either way.
Time to check the {plan} date.|Not the market clock. That one never listens.
Decide what to keep in your toolkit.|The journal doesn’t need a renewal to stay.
Your {plan} period is winding down.|No need to dig through a drawer for the date.
Before the paid period ends.|Free doesn’t mean starting a new journal.
Check what’s next for {plan}.|That’s a choice, not a charge.
A last-week note from Ledger.|The only thing on autopilot is my wardrobe.`,
};
const inks = ['blue','pine','oxblood','navy','slate'];
export const PLAN_CARD_ANGLES = Object.keys(statements);
export function nextPlanPromptCard(context,previousIndex){
 const options=(statements[context]??statements.import).split('\n');
 const index=Number.isInteger(previousIndex)&&previousIndex>=0&&previousIndex<options.length
   ?(previousIndex+1)%options.length:0;
 const [headline,line]=options[index].split('|');
 return {index,headline,line,ink:inks[index%inks.length]};
}
