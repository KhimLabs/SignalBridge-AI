import assert from 'node:assert/strict'
import test from 'node:test'
import { languages } from '../src/languages.ts'
import { normalizationPrompt, readNormalization } from '../src/normalize.ts'
import { checkCard, rewritePrompt } from '../src/rewrite.ts'

// Synthetic examples pending review by fluent speakers. The assertions verify
// deterministic behavior, not model translation quality or route availability.
const samples = {
  en: ['u left your 2 keys here, can i drop them off?', 'You left your 2 keys here. May I drop them off?', 'You left your 2 keys here. May I drop them off?'],
  vi: ['t đưa m 3 cuốn sách r, h m trả t 1 cuốn dc kh?', 'Tôi đã đưa bạn 3 cuốn sách. Bạn có thể trả tôi 1 cuốn được không?', 'I gave you 3 books. Could you return 1 to me?'],
  zh: ['我不能在8点到。可以改到9点吗？', '我8点到不了。可以改到9点吗？', 'I cannot arrive at 8. Could we move it to 9?'],
  hi: ['मैं 4 बजे नहीं आ सकता। क्या 5 बजे मिल सकते हैं?', 'मैं 4 बजे नहीं आ सकता। क्या हम 5 बजे मिल सकते हैं?', 'I cannot come at 4. Can we meet at 5?'],
  es: ['perdí 2 llaves, dnd está recepción?', 'Perdí 2 llaves. ¿Dónde está la recepción?', 'I lost 2 keys. Where is reception?'],
  fr: ['j’ai 2 billets, on peut entrer stp ?', 'J’ai 2 billets. Est-ce que nous pouvons entrer, s’il vous plaît ?', 'I have 2 tickets. May we go in, please?'],
  ar: ['عندي ٢ تذكرتين. هل يمكنني الدخول؟', 'لدي ٢ تذكرتان. هل يمكنني الدخول؟', 'I have 2 tickets. May I enter?'],
  bn: ['আমার ২টি টিকিট আছে। আমি কি ঢুকতে পারি?', 'আমার ২টি টিকিট আছে। আমি কি ভেতরে যেতে পারি?', 'I have 2 tickets. May I go in?'],
  pt: ['vc pode guardar 2 malas?', 'Você pode guardar 2 malas?', 'Could you store 2 bags?'],
  ru: ['У меня 2 билета. Можно войти?', 'У меня 2 билета. Могу я войти?', 'I have 2 tickets. May I go in?'],
  ur: ['میرے پاس ۲ ٹکٹ ہیں۔ کیا میں اندر آ سکتا ہوں؟', 'میرے پاس ۲ ٹکٹ ہیں۔ کیا میں اندر آ سکتا ہوں؟', 'I have 2 tickets. May I come in?'],
  id: ['aku nggak bisa datang jam 2. bisa jam 3?', 'Saya tidak bisa datang jam 2. Apakah jam 3 bisa?', 'I cannot come at 2. Would 3 work?'],
  de: ['hab 2 Bücher verloren, wo ist das Fundbüro?', 'Ich habe 2 Bücher verloren. Wo ist das Fundbüro?', 'I lost 2 books. Where is the lost and found?'],
  ja: ['2時は無理。3時でもいい？', '2時には行けません。3時でもよろしいですか？', 'I cannot come at 2. Would 3 be all right?'],
  ko: ['2시엔 못 가요. 3시는 괜찮아요?', '2시에는 갈 수 없습니다. 3시는 괜찮으신가요?', 'I cannot come at 2. Is 3 all right?'],
  tr: ['2 biletim var. Girebilir miyim?', '2 biletim var. İçeri girebilir miyim?', 'I have 2 tickets. May I go in?'],
  ta: ['என்னிடம் ௨ சீட்டுகள் உள்ளன. உள்ளே வரலாமா?', 'என்னிடம் ௨ சீட்டுகள் உள்ளன. நான் உள்ளே வரலாமா?', 'I have 2 tickets. May I come in?'],
  te: ['నా దగ్గర ౨ టికెట్లు ఉన్నాయి. లోపలికి రావచ్చా?', 'నా దగ్గర ౨ టికెట్లు ఉన్నాయి. నేను లోపలికి రావచ్చా?', 'I have 2 tickets. May I come in?'],
  mr: ['माझ्याकडे २ तिकिटे आहेत. मी आत येऊ का?', 'माझ्याकडे २ तिकिटे आहेत. मी आत येऊ का?', 'I have 2 tickets. May I come in?'],
  th: ['มีตั๋ว ๒ ใบ ขอเข้าได้ไหม?', 'ฉันมีตั๋ว ๒ ใบ ขอเข้าได้ไหม?', 'I have 2 tickets. May I enter?'],
  fa: ['۲ تا بلیت دارم. می‌تونم وارد شم؟', '۲ بلیت دارم. آیا می‌توانم وارد شوم؟', 'I have 2 tickets. May I go in?'],
  pa: ['ਮੇਰੇ ਕੋਲ ੨ ਟਿਕਟਾਂ ਹਨ। ਕੀ ਮੈਂ ਅੰਦਰ ਆ ਸਕਦਾ ਹਾਂ?', 'ਮੇਰੇ ਕੋਲ ੨ ਟਿਕਟਾਂ ਹਨ। ਕੀ ਮੈਂ ਅੰਦਰ ਆ ਸਕਦਾ ਹਾਂ?', 'I have 2 tickets. May I come in?'],
  sw: ['Nina tiketi 2. Naweza kuingia?', 'Nina tiketi 2. Je, ninaweza kuingia?', 'I have 2 tickets. May I go in?'],
  it: ['Ho 2 biglietti, posso entrare?', 'Ho 2 biglietti. Posso entrare?', 'I have 2 tickets. May I enter?'],
  fil: ['May 2 ticket ako. Puwede po bang pumasok?', 'May 2 tiket ako. Puwede po ba akong pumasok?', 'I have 2 tickets. May I go in?'],
  ms: ['Sy ada 2 tiket. Boleh masuk?', 'Saya ada 2 tiket. Boleh saya masuk?', 'I have 2 tickets. May I go in?'],
  nl: ['Ik heb 2 kaartjes, mag ik naar binnen?', 'Ik heb 2 kaartjes. Mag ik naar binnen?', 'I have 2 tickets. May I go in?'],
  pl: ['Mam 2 bilety. Mogę wejść?', 'Mam 2 bilety. Czy mogę wejść?', 'I have 2 tickets. May I go in?'],
  uk: ['У мене 2 квитки. Можна зайти?', 'У мене 2 квитки. Чи можу я зайти?', 'I have 2 tickets. May I come in?'],
  gu: ['મારી પાસે ૨ ટિકિટ છે. શું હું અંદર આવી શકું?', 'મારી પાસે ૨ ટિકિટ છે. શું હું અંદર આવી શકું?', 'I have 2 tickets. May I come in?'],
}

test('all 30 locales have representative normalization and card fixtures', () => {
  assert.deepEqual(Object.keys(samples).sort(), Object.keys(languages).sort())
  for (const [language, [notes, clarified, english]] of Object.entries(samples)) {
    assert.equal(readNormalization(JSON.stringify({ language, text: clarified, ambiguity: '' }), notes).text, clarified, language)
    assert.equal(checkCard(clarified, notes, 'Travel', language), clarified, language)
    assert.equal(checkCard(english, clarified, 'Travel', 'en'), english, language)
    assert.throws(() => checkCard(english.replace(/\d/u, '7'), clarified, 'Travel', 'en'), /numeric/, language)
  }
})

test('mixed text, short clear requests and all tone options are represented', () => {
  const notes = 'Merci, pls wait at Gate 4.'
  const text = 'Merci, please wait at Gate 4.'
  assert.equal(readNormalization(JSON.stringify({ language: 'mul', text, ambiguity: '' }), notes).text, text)
  assert.equal(checkCard('Bitte warten.', 'Bitte warten.', 'Travel', 'de'), 'Bitte warten.')
  for (const tone of ['Polite', 'Neutral', 'Casual', 'Formal']) {
    assert.match(normalizationPrompt(notes, tone), new RegExp('Tone: ' + tone))
    assert.match(rewritePrompt(notes, 'Travel', tone, 'fr'), new RegExp('Tone: ' + tone))
  }
})
