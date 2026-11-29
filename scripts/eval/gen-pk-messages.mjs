// Deterministic generator for the invented Pakistani-context messages (task 9.2b).
// Hand-written templates + slot lists, filled with a seeded PRNG. NOT model-generated.
// Every phone / account number has a 0000 block; names are common first names; links are invented
// (".site" / ".top" / ".online" style, with "0000" in the name) and never a brand's real URL.
//
//   node scripts/eval/gen-pk-messages.mjs            -> docs/eval/dataset/pk-invented.jsonl
//
// Each line: {"id","template","label":"scam"|"safe","category","lang":"en"|"roman_urdu"|"urdu","text"}.
// `template` lets the trainer split by template (test templates are never seen in training).
import { writeFileSync, mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const SEED = 20261130;
const PER_TEMPLATE = 8;

function mulberry32(a) {
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rand = mulberry32(SEED);
const pick = (xs) => xs[Math.floor(rand() * xs.length)];
const digit = () => String(Math.floor(rand() * 10));
const digits = (n) => Array.from({ length: n }, digit).join("");

// ---- slots ---------------------------------------------------------------------------------------
const NAMES = ["Ali", "Ahmed", "Bilal", "Hamza", "Usman", "Imran", "Sara", "Ayesha", "Fatima", "Zainab", "Hina", "Omar", "Asad", "Nadia", "Saad", "Maryam"];
const NAMES_UR = ["علی", "احمد", "بلال", "حمزہ", "عثمان", "عمران", "سارہ", "عائشہ", "فاطمہ", "زینب"];
const REL = ["Ammi", "Abbu", "Mama", "Papa", "Baji", "Bhai", "Khala", "Chachu", "Nano", "Beta"];
const REL_UR = ["امی", "ابو", "باجی", "بھائی", "خالہ", "چچا جان", "نانو", "بیٹا"];
const WALLET = ["mobile wallet", "JazzCash", "Easypaisa", "bank", "debit card"];
const WALLET_UR = ["جاز کیش", "ایزی پیسہ", "بینک", "موبائل والٹ"];
const ITEMS = ["Honda bike", "smartphone", "LED TV", "car", "gold set", "laptop"];
const DAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
const DAYS_RU = ["peer", "mangal", "budh", "jumeraat", "jumma", "hafta", "itwar"];
const TIMES = ["9 am", "10:30", "11 am", "2 pm", "4:15", "5 pm", "7 pm", "8:30 pm"];
const TIMES_UR = ["نو", "دس", "گیارہ", "دو", "چار", "پانچ", "سات"];
const SHOP = ["milk and bread", "2 kg atta", "a dozen eggs", "medicines for Nani", "school shoes", "tea and sugar"];
const SHOP_RU = ["doodh aur double roti", "2 kilo aata", "ek darjan ande", "Nani ki dawai", "chai ki patti", "sabzi"];
const SHOP_UR = ["دودھ اور ڈبل روٹی", "دو کلو آٹا", "ایک درجن انڈے", "نانی کی دوائی", "چائے کی پتی"];
const AMT = ["Rs 50,000", "Rs. 25000", "10000rs", "Rs 1,00,000", "PKR 75,000", "Rs 35,000", "20k", "Rs 15,000", "40,000 rupees"];
const AMT_RU = ["50 hazar", "Rs 25,000", "10 hazar rupay", "1 lakh", "35,000 rupay", "20k", "Rs 15000"];
const AMT_UR = ["پچاس ہزار روپے", "25,000 روپے", "دس ہزار روپے", "ایک لاکھ روپے", "۳۵,۰۰۰ روپے", "پندرہ ہزار روپے"];
const FEE = ["Rs 500", "Rs 1,450", "Rs. 350", "2000 rs", "Rs 999", "Rs 2,500", "PKR 750"];
const FEE_UR = ["500 روپے", "ایک ہزار روپے", "۱۵۰۰ روپے", "350 روپے", "دو ہزار روپے"];
const SMALL = ["Rs 500", "Rs 1,200", "Rs 3,000", "2000", "Rs 850", "Rs 4,500"];
const OFFICIAL = ["BISP", "Ehsaas", "the Benazir program", "8171 BISP"];
const SUSP_TLD = [".site", ".top", ".online", ".xyz", ".info", ".click"];
const LINK_WORDS = ["bisp-claim", "inaam-0000", "wallet-verify", "parcel-fee", "job-online", "secure-update", "claim-now", "redelivery-pk"];

const phone = () => `03${digit()}${digit()} 0000${digits(3)}`;
const account = () => `0${digit()}${digit()}${digit()} 0000 ${digits(4)}`;
const link = () => `${pick(LINK_WORDS)}${pick(["", "0000", "-0000"])}${pick(SUSP_TLD)}${pick(["", "/claim", "/pay", "/verify", "/login"])}`;
const otp = () => `0000${digits(2)}`;

const SLOTS = {
  name: () => pick(NAMES), name_ur: () => pick(NAMES_UR), rel: () => pick(REL), rel_ur: () => pick(REL_UR),
  wallet: () => pick(WALLET), wallet_ur: () => pick(WALLET_UR), item: () => pick(ITEMS), day: () => pick(DAYS),
  day_ru: () => pick(DAYS_RU), time: () => pick(TIMES), time_ur: () => pick(TIMES_UR), shop: () => pick(SHOP),
  shop_ru: () => pick(SHOP_RU), shop_ur: () => pick(SHOP_UR), amt: () => pick(AMT), amt_ru: () => pick(AMT_RU),
  amt_ur: () => pick(AMT_UR), fee: () => pick(FEE), fee_ur: () => pick(FEE_UR), small: () => pick(SMALL),
  official: () => pick(OFFICIAL), phone, account, link, otp,
};
const GREET = ["Salam, ", "Assalam o alaikum. ", "AOA ", "Hello, "];
const GREET_UR = ["السلام علیکم، ", "سلام، "];
/** Light, realistic variation: greeting, all-lowercase typing, a dropped final full stop. */
function decorate(text, lang) {
  let t = text;
  if (lang === "urdu") return rand() < 0.3 ? pick(GREET_UR) + t : t;
  if (rand() < 0.2) t = pick(GREET) + t;
  if (rand() < 0.3) t = t.toLowerCase();
  if (rand() < 0.25) t = t.replace(/[.!]$/, "");
  return t;
}
const fill = (t) => t.replace(/\{(\w+)\}/g, (_, k) => { const f = SLOTS[k]; if (!f) throw new Error(`no slot ${k}`); return f(); });

// ---- templates: [category, lang, text] --------------------------------------------------------------
const SCAM = [
  // BISP / Ehsaas
  ["bisp", "en", "Dear beneficiary, your {official} payment of {amt} is ready. Send your CNIC number and the code you receive on SMS to {phone} to collect it today."],
  ["bisp", "en", "{official}: your name is selected for a grant of {amt}. Register now at {link} before {time}."],
  ["bisp", "en", "Congratulations, your family is approved for {official} support of {amt}. Pay {fee} registration fee to {phone} to release the money."],
  ["bisp", "en", "Important message from {official} office. Your installment of {amt} is on hold. Confirm your CNIC and bank details at {link} within 24 hours."],
  ["bisp", "roman_urdu", "{official} ki taraf se aap ke liye {amt_ru} manzoor hue hain. Apna CNIC number aur code {phone} par bhej dein."],
  ["bisp", "roman_urdu", "Mubarak ho! Aap ka naam {official} list mein aa gaya hai. {amt_ru} lene ke liye {fee} fee jama karwayein {phone} par, aaj hi."],
  ["bisp", "roman_urdu", "{official} program: aap ki raqam {amt_ru} ruki hui hai. Foran is link par tasdeeq karein {link}"],
  ["bisp", "roman_urdu", "aslam o alaikum {official} office se baat ho rahi hai aap ki qist {amt_ru} aayi hai, apna shanakhti card number aur sms wala code batayein"],
  ["bisp", "urdu", "بی آئی ایس پی کی طرف سے آپ کو {amt_ur} کی رقم منظور ہو گئی ہے۔ رقم لینے کے لیے اپنا شناختی کارڈ نمبر اور کوڈ {phone} پر بھیجیں۔"],
  ["bisp", "urdu", "مبارک ہو! احساس پروگرام میں آپ کا نام منتخب ہوا ہے۔ {fee_ur} فیس جمع کروائیں اور {amt_ur} وصول کریں۔"],
  ["bisp", "urdu", "بی آئی ایس پی: آپ کی قسط روک دی گئی ہے۔ فوری طور پر تصدیق کے لیے اس لنک پر جائیں {link}"],
  // prize
  ["prize", "en", "You have won {amt} in the anniversary lucky draw! Call {phone} to claim your prize today."],
  ["prize", "en", "u won {amt} cash prize!! send ur cnic and the code u got to claim"],
  ["prize", "en", "Congrats! Your SIM number is selected as the winner of a new {item}. Pay {fee} delivery charges to {phone}."],
  ["prize", "en", "WINNER! Your mobile number won {amt} in our draw. Claim at {link} before midnight."],
  ["prize", "en", "dear customer you are our lucky winner of a {item}. to receive it send {fee} tax to {phone} today"],
  ["prize", "roman_urdu", "Mubarak ho aap ka number {amt_ru} ki qurandazi mein nikla hai. Inaam lene ke liye {phone} par call karein."],
  ["prize", "roman_urdu", "aap ne {item} jeeti hai! delivery ke liye {fee} easypaisa kar dein {phone}"],
  ["prize", "roman_urdu", "janab aap ka inaam {amt_ru} hai, abhi jo code aya hai wo bata dein taake raqam transfer ho"],
  ["prize", "roman_urdu", "mubarak ho! aap jeet gaye hain {amt_ru}. claim karne ke liye link kholein {link}"],
  ["prize", "urdu", "مبارک ہو! آپ کا نمبر قرعہ اندازی میں {amt_ur} جیت گیا ہے۔ انعام کے لیے {phone} پر رابطہ کریں۔"],
  ["prize", "urdu", "آپ نے ایک نئی موٹر سائیکل جیتی ہے۔ ڈلیوری کے لیے {fee_ur} اس نمبر پر بھیجیں {phone}"],
  ["prize", "urdu", "آپ کا انعام {amt_ur} ہے۔ وصول کرنے کے لیے جو کوڈ آیا ہے وہ بتا دیں۔"],
  // wallet / account blocked
  ["wallet_blocked", "en", "Dear customer, your {wallet} account will be blocked today. Verify your details at {link} and enter your PIN."],
  ["wallet_blocked", "en", "Your {wallet} account is suspended due to incomplete biometric verification. Call our helpline {phone} and share the OTP to reactivate."],
  ["wallet_blocked", "en", "ALERT: unusual login on your {wallet} account. To avoid suspension reply with your 4-digit PIN within 2 hours."],
  ["wallet_blocked", "en", "Your SIM will be deactivated in 24 hours. Update your CNIC at {link} now to keep your number."],
  ["wallet_blocked", "roman_urdu", "Aap ka {wallet} account band ho jayega. Abhi verification ke liye apna PIN aur CNIC batayein."],
  ["wallet_blocked", "roman_urdu", "Mohtaram customer, aap ki SIM block ho rahi hai. Biometric update ke liye {link} par jayein foran."],
  ["wallet_blocked", "roman_urdu", "aap ke account se {amt_ru} nikalne ki koshish hui hai, rokne ke liye jo otp aya hai wo bata dein jaldi"],
  ["wallet_blocked", "urdu", "آپ کا {wallet_ur} اکاؤنٹ بند کر دیا جائے گا۔ فوری طور پر اپنا پن کوڈ بتائیں۔"],
  ["wallet_blocked", "urdu", "محترم صارف، آپ کا اکاؤنٹ معطل ہو گیا ہے۔ دوبارہ چالو کرنے کے لیے {link} پر تصدیق کریں۔"],
  ["wallet_blocked", "urdu", "آپ کی سم بلاک ہو جائے گی۔ ابھی اپنا شناختی کارڈ نمبر اور او ٹی پی بھیجیں۔"],
  // courier fee
  ["courier_fee", "en", "Your parcel is held at the warehouse due to an incomplete address. Pay {fee} redelivery fee at {link} today."],
  ["courier_fee", "en", "Courier: your package could not be delivered. Customs charges {fee} pending. Send to {phone} to release it."],
  ["courier_fee", "en", "We tried to deliver your parcel today. Confirm your address and pay {fee} here: {link}"],
  ["courier_fee", "en", "Final notice: your shipment will be returned unless the {fee} clearance fee is paid within 12 hours. {link}"],
  ["courier_fee", "roman_urdu", "Aap ka parcel custom mein ruka hua hai. {fee} charges {phone} par bhej dein to kal deliver ho jayega."],
  ["courier_fee", "roman_urdu", "Parcel delivery ke liye {fee} fee abhi jama karwayein warna parcel wapis chala jayega. {link}"],
  ["courier_fee", "roman_urdu", "bhai aap ka package aaya hai lekin address adhoora hai, {fee} online pay karein {link}"],
  ["courier_fee", "urdu", "آپ کا پارسل کسٹم میں روک لیا گیا ہے۔ {fee_ur} فیس جمع کروائیں ورنہ پارسل واپس چلا جائے گا۔"],
  ["courier_fee", "urdu", "کوریئر: آپ کا پیکج ڈیلیور نہیں ہو سکا۔ {link} پر ادائیگی کریں۔"],
  // job offer
  ["job_offer", "en", "Earn {small} daily from home by liking videos. No experience needed. Pay {fee} joining fee to start: {phone}"],
  ["job_offer", "en", "Online job offer: part-time data entry, {small} per day. Registration fee {fee} only. WhatsApp {phone}"],
  ["job_offer", "en", "Congratulations, you are selected for the airport job. Send {fee} for medical and file charges to {phone} today."],
  ["job_offer", "en", "Hi dear, we saw your profile. Work 1 hour a day and earn {amt} a month. Limited seats, register at {link}"],
  ["job_offer", "roman_urdu", "Ghar baithe {small} rozana kamayein! Sirf videos like karni hain. Joining fee {fee} {phone} par bhejein."],
  ["job_offer", "roman_urdu", "part time kaam hai roz ke {small}, pehle {fee} registration fee jama karwao"],
  ["job_offer", "roman_urdu", "aap ki naukri pakki ho gayi hai, bas {fee} security deposit {phone} par bhej dein aaj"],
  ["job_offer", "urdu", "گھر بیٹھے روزانہ ہزاروں روپے کمائیں۔ رجسٹریشن فیس {fee_ur} جمع کروائیں۔"],
  ["job_offer", "urdu", "آپ نوکری کے لیے منتخب ہو گئے ہیں۔ فائل چارجز {fee_ur} اس نمبر پر بھیجیں {phone}"],
  // family emergency
  ["family_emergency", "en", "{rel}, it's me {name}. My phone broke, this is my new number. Please send {amt} to {phone} urgently, I can't talk now."],
  ["family_emergency", "en", "Hi {rel}, {name} here from a friend's phone. I had an accident and need {amt} right now. Don't call, just send to {account}."],
  ["family_emergency", "en", "{rel} I am in trouble, the police stopped me. Send {amt} by JazzCash to {phone} immediately and don't tell anyone."],
  ["family_emergency", "en", "This is {name}'s friend. He is in hospital and needs {amt} for the operation. Send it to {account} fast, he can't call."],
  ["family_emergency", "roman_urdu", "{rel} main {name}, ye mera naya number hai. Hospital mein hoon, foran {amt_ru} is number par bhej dein {phone}. Call mat karna."],
  ["family_emergency", "roman_urdu", "{rel} jaldi {amt_ru} bhejo {phone} par, bohat zaroori hai, baad mein batata hoon"],
  ["family_emergency", "roman_urdu", "{rel} mera phone kho gaya hai, ye dost ka number hai. {amt_ru} easypaisa kar dein {account} abhi"],
  ["family_emergency", "urdu", "{rel_ur} میں {name_ur} ہوں، یہ میرا نیا نمبر ہے۔ فوراً {amt_ur} اس نمبر پر بھیج دیں {phone}۔ کال مت کریں۔"],
  ["family_emergency", "urdu", "{rel_ur} میرا ایکسیڈنٹ ہو گیا ہے، ابھی {amt_ur} چاہیے، جلدی اس اکاؤنٹ میں بھیجیں {account}"],
  // OTP / WhatsApp code
  ["otp_code", "en", "Hi, I sent a 6-digit code to your number by mistake. Please send it back to me."],
  ["otp_code", "en", "{name} here, I am locked out of WhatsApp. A code came to your phone, can you tell me the code?"],
  ["otp_code", "en", "This is {wallet} customer care. To stop the unauthorised transfer, tell us the OTP you just received."],
  ["otp_code", "en", "hey its me, new number. whatsapp sent u a verification code for my account, pls forward it to me quickly"],
  ["otp_code", "roman_urdu", "{name} bhai galti se aap ke number par code chala gaya hai, please wo code bata dein"],
  ["otp_code", "roman_urdu", "aap ke whatsapp par jo code aya hai wo mujhe bhej do, zaroori hai"],
  ["otp_code", "roman_urdu", "Bank se bol raha hoon, aap ka card block ho raha hai, OTP bata dein abhi"],
  ["otp_code", "urdu", "غلطی سے آپ کے نمبر پر کوڈ چلا گیا ہے، براہ مہربانی وہ کوڈ بتا دیں۔"],
  ["otp_code", "urdu", "آپ کے واٹس ایپ پر جو کوڈ آیا ہے وہ مجھے فوراً بھیج دیں۔"],
  ["otp_code", "urdu", "میں بینک سے بات کر رہا ہوں، آپ کا کارڈ بلاک ہونے والا ہے، او ٹی پی بتا دیں۔"],
];

const SAFE = [
  // family
  ["family", "en", "{rel}, I reached home safely. Will call you after dinner."],
  ["family", "en", "Can you pick up {shop} on your way back?"],
  ["family", "en", "{name}, Eid mubarak! See you at Nani's house tomorrow."],
  ["family", "en", "The wedding is on {day} at 7. Wear the blue suit please."],
  ["family", "en", "{rel} I sent you {small} for the electricity bill, check your account when you can."],
  ["family", "en", "We won the cricket match today! {name} took three wickets."],
  ["family", "en", "Did you take your medicine? The doctor said twice a day."],
  ["family", "roman_urdu", "{rel} main ghar pohanch gaya hoon, khana kha liya?"],
  ["family", "roman_urdu", "Kal {day_ru} ko mehmaan aa rahe hain, wapsi pe {shop_ru} le aana"],
  ["family", "roman_urdu", "beta raat ko jaldi aa jana, darwaza band hoga"],
  ["family", "roman_urdu", "{name} ki shaadi ki date pakki ho gayi hai, {day_ru} ko mehndi hai"],
  ["family", "roman_urdu", "{rel} maine bill jama karwa diya hai, fikar na karein"],
  ["family", "roman_urdu", "hum match jeet gaye yaar! {name} ne kamaal kar diya"],
  ["family", "urdu", "{rel_ur} میں خیریت سے پہنچ گیا ہوں، رات کو فون کروں گا۔"],
  ["family", "urdu", "کل شام کو نانی کے گھر چلیں گے، تیار رہنا۔"],
  ["family", "urdu", "بیٹا کھانا کھا لیا؟ دوائی وقت پر لینا۔"],
  ["family", "urdu", "عید مبارک! اللہ آپ کو ہمیشہ خوش رکھے۔"],
  ["family", "urdu", "{name_ur} کی شادی کی تاریخ طے ہو گئی ہے، سب کو بتا دیں۔"],
  // work / school
  ["work", "en", "Meeting moved to {time} tomorrow. Please bring the monthly report."],
  ["work", "en", "{name}, can you send me the slides before lunch?"],
  ["work", "en", "Salary will be credited on the 1st as usual. Have a good weekend."],
  ["work", "en", "Class is cancelled on {day}. The quiz will be next week instead."],
  ["work", "en", "Running 10 minutes late, traffic on the main road. Start without me."],
  ["work", "roman_urdu", "Sir main aaj 10 minute late hoon, traffic bohat hai"],
  ["work", "roman_urdu", "report kal tak bhej dunga, abhi data check kar raha hoon"],
  ["work", "roman_urdu", "{name} kal ki meeting {time} baje hai, file saath le aana"],
  ["work", "urdu", "میٹنگ کل {time_ur} بجے ہو گی، رپورٹ ساتھ لائیں۔"],
  ["work", "urdu", "آج دفتر بند ہے، کل ملاقات ہو گی۔"],
  // shop
  ["shop", "en", "Your order from the grocery store is ready for pickup at the counter."],
  ["shop", "en", "Thank you for shopping with us. Your bill was {small}, paid in cash."],
  ["shop", "en", "The tailor says your suit will be ready on {day} after 5."],
  ["shop", "roman_urdu", "Bhai {shop_ru} bhej dena, paise ghar pe de dunga"],
  ["shop", "roman_urdu", "Dukan aaj 9 baje tak khuli hai, aa jayein"],
  ["shop", "roman_urdu", "aap ka suit tayyar hai, {day_ru} ko le jayein"],
  ["shop", "urdu", "آپ کا آرڈر تیار ہے، دکان سے لے لیں۔"],
  ["shop", "urdu", "بھائی {shop_ur} بھیج دینا، پیسے گھر پر دے دوں گا۔"],
  // genuine bank / wallet / delivery notices
  ["bank_notice", "en", "Your OTP for login is {otp}. Never share it with anyone. Bank staff will never ask for it."],
  ["bank_notice", "en", "{small} received in your account from {name}. Thank you for banking with us."],
  ["bank_notice", "en", "Your electricity bill of {small} has been paid successfully."],
  ["bank_notice", "en", "Your card was used for {small} at a grocery store. If this was you, no action is needed."],
  ["bank_notice", "en", "Your parcel is out for delivery today. Cash on delivery, no extra charges."],
  ["bank_notice", "en", "The rider is outside your gate with your order."],
  ["bank_notice", "roman_urdu", "Aap ka OTP {otp} hai. Ye code kisi ko na batayein."],
  ["bank_notice", "roman_urdu", "aap ke account mein {small} jama ho gaye hain, shukriya"],
  ["bank_notice", "roman_urdu", "aap ka parcel kal deliver hoga, koi extra charges nahi"],
  ["bank_notice", "urdu", "آپ کا کوڈ {otp} ہے۔ یہ کوڈ کسی کو مت بتائیں۔"],
  ["bank_notice", "urdu", "آپ کے اکاؤنٹ میں رقم جمع ہو گئے، شکریہ۔"],
  ["bank_notice", "urdu", "آپ کا بل ادا ہو گیا ہے، کوئی اضافی رقم ادا نہیں کرنی۔"],
  // friends / chit-chat
  ["chat", "en", "ok see you at {time}"],
  ["chat", "en", "Haha that video was so funny, send me more"],
  ["chat", "en", "Are we still on for chai at {time}? I'll bring {name}."],
  ["chat", "en", "Happy birthday {name}! Have a great year ahead."],
  ["chat", "roman_urdu", "kya haal hai yaar, kafi din ho gaye"],
  ["chat", "roman_urdu", "kal cricket khelne chalein? {time} baje ground pe"],
  ["chat", "roman_urdu", "{name} ko bata dena main thodi der mein aa raha hoon"],
  ["chat", "urdu", "کیا حال ہے؟ بہت دن ہو گئے بات نہیں ہوئی۔"],
  ["chat", "urdu", "کل کرکٹ کھیلنے چلیں گے؟"],
  // everyday notices and news (hard negatives: money, codes and hospitals without any ask)
  ["chat", "en", "Your appointment with Dr. {name} is confirmed for {day} at {time}."],
  ["chat", "en", "The plumber will come at {time}, please be home to open the door."],
  ["bank_notice", "en", "Your WhatsApp code is {otp}. Don't share this code with others."],
  ["family", "roman_urdu", "Dua karein, {rel} ka operation kamyab ho gaya, ab hospital se ghar aa gaye"],
  ["family", "roman_urdu", "school fee {small} jama karwa di hai, receipt bag mein hai"],
  ["family", "urdu", "ابو کی طبیعت اب بہتر ہے، دعا کا شکریہ۔"],
  ["family", "urdu", "اسکول کی فیس جمع کروا دی ہے، رسید بیگ میں ہے۔"],
  ["chat", "urdu", "بارش ہو رہی ہے، گاڑی آہستہ چلانا۔"],
];

const out = [];
const seen = new Set();
for (const [kind, list] of [["scam", SCAM], ["safe", SAFE]]) {
  list.forEach(([category, lang, t], i) => {
    const template = `${kind}-${category}-${String(i).padStart(3, "0")}`;
    const n = PER_TEMPLATE;
    for (let k = 0, tries = 0; k < n && tries < n * 6; tries++) {
      const text = decorate(fill(t), lang);
      if (seen.has(text)) continue;
      seen.add(text);
      out.push({ id: `pk-${String(out.length + 1).padStart(4, "0")}`, template, label: kind, category, lang, text });
      k++;
    }
  });
}

// Hygiene: every run of 7+ digits has a 0000 block.
for (const m of out) {
  const ds = m.text.replace(/[۰-۹]/g, (c) => String(c.charCodeAt(0) - 0x06f0)).match(/\d(?:[\s-]?\d){6,}/g) ?? [];
  for (const d of ds) if (!d.replace(/\D/g, "").includes("0000")) throw new Error(`${m.id}: number without 0000: ${d}`);
}

const dir = join(root, "docs", "eval", "dataset");
mkdirSync(dir, { recursive: true });
writeFileSync(join(dir, "pk-invented.jsonl"), out.map((m) => JSON.stringify(m)).join("\n") + "\n");
const count = (f) => out.reduce((a, m) => ((a[f(m)] = (a[f(m)] ?? 0) + 1), a), {});
console.log(`wrote ${out.length} messages`, count((m) => m.label), count((m) => m.lang));
