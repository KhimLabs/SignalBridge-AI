import assert from 'node:assert/strict'
import test from 'node:test'
import { acceptResponse, canSendCloud, checkCard, redact, rewritePrompt, validNotes } from '../src/rewrite.ts'

test('empty and oversized drafts are rejected', () => {
  assert.equal(validNotes(' \n '), false)
  assert.equal(validNotes('x'.repeat(601)), false)
  assert.throws(() => rewritePrompt('', 'Campus'))
})

test('masking removes common identifiers while preserving the request', () => {
  const notes = 'Lost my card. Student ID: S1234567, lia@example.test, +84 912 345 678. Where do I get help?'
  const masked = redact(notes)
  assert.equal(masked, 'Lost my card. [redacted], [redacted], [redacted]. Where do I get help?')
  assert.equal(redact(masked), masked)
  assert.equal(redact('passport: XYZ123456; desk opens at 9'), '[redacted]; desk opens at 9')
})

test('cloud guard rejects decline, offline, raw identifiers, and purely masked text', () => {
  assert.equal(canSendCloud('I need a replacement card.', false, true), false)
  assert.equal(canSendCloud('I need a replacement card.', true, false), false)
  assert.equal(canSendCloud('My email is lia@example.test.', true, true), false)
  assert.equal(canSendCloud('[redacted].', true, true), false)
  assert.equal(canSendCloud('Can I replace my card? [redacted]', true, true), true)
})

test('prompt frames notes as data and asks to preserve supplied facts', () => {
  const notes = 'lost student card\nneed library access'
  const prompt = rewritePrompt(notes, 'Campus')
  assert.match(prompt, /Never invent facts/)
  assert.equal(prompt, rewritePrompt(notes, 'Travel'))
  assert.equal(prompt, rewritePrompt(notes, 'General Help'))
  assert.ok(prompt.endsWith(JSON.stringify(notes)))
})

test('question and metadata guards reject the observed failure and novel equivalents', () => {
  const bus = 'i missed my bus, when is the next one?'
  for (const context of ['Campus', 'Travel', 'General Help']) {
    assert.throws(() => checkCard('The next bus is scheduled for \\[time].', bus, context))
    assert.throws(() => checkCard('The next bus leaves soon.', bus, context))
    assert.equal(checkCard('I missed my bus. When is the next one?', bus, context), 'I missed my bus. When is the next one?')
  }
  assert.throws(() => checkCard('Campus Library: May I enter?', 'May I enter?', 'Campus'))
  assert.throws(() => checkCard('It costs {amount}.', 'How much does the charger cost?'))
  assert.throws(() => checkCard('Turn right at the corner.', 'How do I get to the pharmacy?'))
  assert.throws(() => checkCard('Output:\nPlease help me.', 'pls help'))
  assert.throws(() => checkCard('Meet Hana at 08:30.', 'Meet Hana at 30:08.'))
  assert.throws(() => checkCard('“ ”', 'Please help me.'))
  assert.equal(checkCard('“May I use [Gate B]?”', 'May I use [Gate B]?'), 'May I use [Gate B]?')
  assert.equal(checkCard('Did Mai say “wait here”?', 'did Mai say “wait here”?'), 'Did Mai say “wait here”?')
  assert.equal(checkCard('هل أعيد جواز السفر؟', 'Should I return the passport?'), 'هل أعيد جواز السفر؟')
  assert.equal(checkCard('Could you help me?', 'could you help me? {optional}'), 'Could you help me?')
})

test('card rejects added placeholders, changed numbers, and repeated sentences', () => {
  assert.throws(() => checkCard('When is the next bus to [redacted]?', 'When is the next bus?'))
  assert.throws(() => checkCard('Bus 12 leaves at 8:15.', 'Bus 12 at 8:30'))
  assert.throws(() => checkCard('Bus 12. Bus 12.', 'Bus 12.'))
  assert.throws(() => checkCard('Please help. Please help.', 'Please help.'))
  assert.equal(checkCard('Is bus 12 at 8:30?', 'Bus 12 at 8:30?'), 'Is bus 12 at 8:30?')
})

test('permission, ability, obligation, and past questions remain distinct', () => {
  const vn = 'Tôi làm mất thẻ. Tôi có vào thư viện được không?'
  assert.throws(() => checkCard('I lost my card. Did I get into the library?', vn))
  assert.throws(() => checkCard('I lost my student ID card, have I been able to enter the library yet?',
    't bị mất thẻ sv, h t có vào thư viện dc kh m'))
  assert.throws(() => checkCard('I lost my card. Could you tell me whether I was allowed in?', vn))
  assert.equal(checkCard('I lost my card. May I enter the library?', vn), 'I lost my card. May I enter the library?')
  assert.throws(() => checkCard('Am I allowed to pick up the package?', 'Did I pick up the package?'))
  assert.throws(() => checkCard('Can I collect the exhibits?', 'Must I collect the exhibits?'))
  assert.throws(() => checkCard('Can I lift the case?', 'Am I allowed to lift the case?'))
  assert.equal(checkCard('Could you tell me whether I can lift the case?', 'Can I lift the case?'), 'Could you tell me whether I can lift the case?')
})

test('rejects invented empathy, urgency and dropped negation without stripping expressed emotion', () => {
  const plain = 'I missed the ferry. What time is the next departure?'
  for (const lead of ['Oh gosh,', 'Oh dear,', 'I’m so sorry.', 'I am in a hurry.']) {
    assert.throws(() => checkCard(lead + ' I missed the ferry. What time is the next departure?', plain))
  }
  assert.throws(() => checkCard('I can carry 6 kg at 09:30.', 'I cannot carry 6 kg at 09:30.'))
  assert.throws(() => checkCard("I won't return the locker key.", 'I will return the locker key.'), /reversed/)
  assert.equal(checkCard('I cannot carry 6 kg.', "I can't carry 6 kg."), 'I cannot carry 6 kg.')
  assert.throws(() => checkCard('I can bring 2 boxes.', 'Tôi không thể mang 2 hộp.'))
  assert.equal(checkCard('I cannot carry 6 kg at 09:30.', 'I cannot carry 6 kg at 09:30.'), 'I cannot carry 6 kg at 09:30.')
  assert.equal(checkCard('I’m worried. Could we move this meeting?', 'I am worried. Can we move this meeting?'), 'I’m worried. Could we move this meeting?')
  assert.throws(() => checkCard('I’m sorry. I’m worried. Could we move this meeting?', 'I am worried. Can we move this meeting?'))
})

test('response accepts the SDK enum values for cloud and on-device', () => {
  assert.equal(acceptResponse('on_device', { inferenceSource: 'on_device', text: () => ' Help, please. ' }), 'Help, please.')
  assert.equal(acceptResponse('in_cloud', { inferenceSource: 'in_cloud', text: () => 'Could you help?' }), 'Could you help?')
})

test('preserves background events, certainty and conversation roles in English', () => {
  const note = 'I missed the coach, can I use my pass on the next one?'
  assert.throws(() => checkCard('Can I use my pass on the next one?', note), /omitted/)
  assert.throws(() => checkCard('I seem to have missed the coach. Can I use my pass next time?', note), /uncertainty/)
  assert.throws(() => checkCard('Could I collect a new badge?', 'I lost my badge. Could I collect a new one?'), /omitted/)
  assert.equal(checkCard('Can I use my pass on the next coach because I missed mine?', note),
    'Can I use my pass on the next coach because I missed mine?')
  assert.throws(() => checkCard('I left the keys here.', 'I think I left the keys here.'), /uncertainty/)
  assert.equal(checkCard('I might have left my keys here.', 'I think I left my keys here.'), 'I might have left my keys here.')
  assert.throws(() => checkCard('You lent me the access card.', 'I lent you the access card.'), /exchanged/)
  assert.equal(checkCard('I lent you the access card yesterday.', 'I lent you the access card yesterday.'),
    'I lent you the access card yesterday.')
})

test('preserves numeric values written with different decimal glyphs', () => {
  assert.equal(checkCard('أحتاج إلى ٢ تذكرتين عند الساعة ٠٨:٣٠.', 'I need 2 tickets at 08:30.', 'Travel', 'ar'),
    'أحتاج إلى ٢ تذكرتين عند الساعة ٠٨:٣٠.')
  assert.throws(() => checkCard('أحتاج إلى ٣ تذاكر عند الساعة ٠٨:٣٠.', 'I need 2 tickets at 08:30.', 'Travel', 'ar'), /numeric/)
})

test('allows natural indirect questions and common causal rewrites without dropping the original situation', () => {
  const notes = 'I forgot my badge. Can I get a replacement?'
  assert.equal(checkCard("I forgot my badge. I'd like to know whether I can get a replacement.", notes),
    "I forgot my badge. I'd like to know whether I can get a replacement.")
  assert.equal(checkCard('Can I get a replacement now that I have forgotten my badge?', notes),
    'Can I get a replacement now that I have forgotten my badge?')
  assert.throws(() => checkCard("I'd like to know whether I can get a replacement.", notes), /omitted/)
  assert.throws(() => checkCard("I forgot my badge. I'd like to know whether I already got a replacement.", notes), /question changed/)
})

test('cloud-only response returns SDK text when inferenceSource is absent', () => {
  const response = {
    candidates: [{ content: { parts: [{ text: ' Could you help? ' }] }, finishReason: 'STOP' }],
    text() { return this.candidates[0].content.parts[0].text },
  }
  assert.equal(acceptResponse('in_cloud', response), 'Could you help?')
})

test('response rejects conflicting or unknown provenance and missing local provenance', () => {
  const text = () => 'Help'
  assert.throws(() => acceptResponse('on_device', { inferenceSource: 'in_cloud', text }), /inference source/)
  assert.throws(() => acceptResponse('in_cloud', { inferenceSource: 'on_device', text }), /inference source/)
  assert.throws(() => acceptResponse('in_cloud', { inferenceSource: 'unknown', text }), /inference source/)
  assert.throws(() => acceptResponse('on_device', { text }), /inference source/)
})

test('response rejects empty text and preserves SDK text extraction errors', () => {
  assert.throws(() => acceptResponse('in_cloud', { text: () => ' ' }), /no message/)
  const blocked = new Error('SDK blocked this response')
  assert.throws(() => acceptResponse('in_cloud', { text() { throw blocked } }), error => error === blocked)
})
