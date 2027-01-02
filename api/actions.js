// «مدينتك أذكى؟» — match server (Render Node service / Vercel Serverless)
// Implements the same action protocol the web client uses:
//   POST /actions  { "action": "findMatch", "args": { ... } }  ->  { "data": ... }
// (vercel.json rewrites /actions to this function; server.js mounts it on Render.)
//
// Storage: Upstash Redis / Vercel KV over REST when env vars are present
// (UPSTASH_REDIS_REST_URL + UPSTASH_REDIS_REST_TOKEN, or the KV_REST_API_*
// pair Vercel injects). THIS IS REQUIRED FOR PERSISTENCE: without it the
// fallback is in-memory storage, and the Render free service spins down
// after ~15 minutes idle (and restarts on every deploy) — each restart
// wipes RAM, so every city vanishes from the leaderboard, all-time
// included. With the two Upstash env vars set (free tier, no card) the
// boards survive sleep, restarts and redeploys forever. GET /health
// reports which mode is live ("storage": "durable-redis" | "memory-ephemeral").
// Matchmaking mutations are serialized through an in-process lock so two
// simultaneous searches can never create two invisible queue entries.
//
// Matchmaking invariants (the fix for "we both searched and never saw
// each other"):
//  - A waiting room is matchable only while its owner keeps polling
//    (lastSeen freshness), so closed tabs expire out of the queue and an
//    actively searching player never expires.
//  - findMatch never just hands back an existing waiting room: it refreshes
//    it into the public queue and merges with any other waiting player.
//    The client re-calls findMatch while searching, so even a past race
//    (two queue entries) heals within seconds.
//  - Pairing is oldest-first regardless of city (same-city rivals pair too).
//  - Switching between public search and challenge room re-purposes the
//    same waiting room instead of leaving a stale entry behind.

const ANSWER_MS = 10_000;
const ROUND_MS = 13_500;
const TOTAL_MS = ROUND_MS * 5;
// VS countdown after pairing. 5s (not 3.5s) so the waiting player — who
// learns about the match on their next poll — never loses Q1 time to
// network/storage latency.
const COUNTDOWN_MS = 5_000;
const PUBLIC_FRESH_MS = 45_000;
const CHALLENGE_FRESH_MS = 3 * 60_000;
const ONLINE_FRESH_MS = 45_000;

// ---------- «أذكى مدينة» questions: AI generation + rotating bank ----------
// Fresh AI set per match (shared daily set in daily mode) when an AI key is
// configured (GEMINI_API_KEY or OPENAI_API_KEY env/secret); otherwise a
// large rotating bank picked avoiding questions either player has seen.
// The bank below is injected from client/src/questions.ts by
// scripts/sync-questions.py — do not edit it here.
// <QUESTION_BANK>
const QUESTION_BANK = [{"id":"geo01","category":"geography","difficulty":"easy","ar":"ما عاصمة اليابان؟","en":"What is the capital of Japan?","optionsAr":["طوكيو","كيوتو","أوساكا","ناغويا"],"optionsEn":["Tokyo","Kyoto","Osaka","Nagoya"],"correct":0},{"id":"geo02","category":"geography","difficulty":"easy","ar":"ما أكبر محيط في العالم؟","en":"What is the largest ocean on Earth?","optionsAr":["الأطلسي","الهندي","المتجمد الشمالي","الهادئ"],"optionsEn":["Atlantic","Indian","Arctic","Pacific"],"correct":3},{"id":"geo03","category":"geography","difficulty":"easy","ar":"ما أطول نهر في العالم؟","en":"What is the longest river in the world?","optionsAr":["الأمازون","النيل","اليانغتسي","الميسيسيبي"],"optionsEn":["Amazon","Nile","Yangtze","Mississippi"],"correct":1},{"id":"geo04","category":"geography","difficulty":"easy","ar":"في أي قارة تقع مصر؟","en":"On which continent is Egypt?","optionsAr":["آسيا","أوروبا","أفريقيا","أمريكا الجنوبية"],"optionsEn":["Asia","Europe","Africa","South America"],"correct":2},{"id":"geo05","category":"geography","difficulty":"easy","ar":"ما عاصمة فرنسا؟","en":"What is the capital of France?","optionsAr":["لندن","باريس","روما","مدريد"],"optionsEn":["London","Paris","Rome","Madrid"],"correct":1},{"id":"geo06","category":"geography","difficulty":"easy","ar":"ما أكبر دولة في العالم من حيث المساحة؟","en":"What is the largest country by area?","optionsAr":["كندا","الصين","روسيا","أمريكا"],"optionsEn":["Canada","China","Russia","USA"],"correct":2},{"id":"geo07","category":"geography","difficulty":"easy","ar":"ما البحر الذي يفصل بين السعودية وأفريقيا؟","en":"Which sea separates Saudi Arabia from Africa?","optionsAr":["الخليج العربي","البحر الأحمر","بحر العرب","البحر المتوسط"],"optionsEn":["Arabian Gulf","Red Sea","Arabian Sea","Mediterranean Sea"],"correct":1},{"id":"geo08","category":"geography","difficulty":"medium","ar":"ما عاصمة أستراليا؟","en":"What is the capital of Australia?","optionsAr":["سيدني","ملبورن","كانبرا","بيرث"],"optionsEn":["Sydney","Melbourne","Canberra","Perth"],"correct":2},{"id":"geo09","category":"geography","difficulty":"medium","ar":"ما أكبر صحراء حارة في العالم؟","en":"What is the largest hot desert in the world?","optionsAr":["الربع الخالي","الصحراء الكبرى","غوبي","كالاهاري"],"optionsEn":["Empty Quarter","Sahara","Gobi","Kalahari"],"correct":1},{"id":"geo10","category":"geography","difficulty":"medium","ar":"ما عاصمة كندا؟","en":"What is the capital of Canada?","optionsAr":["تورونتو","فانكوفر","أوتاوا","مونتريال"],"optionsEn":["Toronto","Vancouver","Ottawa","Montreal"],"correct":2},{"id":"geo11","category":"geography","difficulty":"medium","ar":"أي دولة تضم أكبر عدد من الجزر؟","en":"Which country has the most islands?","optionsAr":["إندونيسيا","السويد","الفلبين","اليابان"],"optionsEn":["Indonesia","Sweden","Philippines","Japan"],"correct":1},{"id":"geo12","category":"geography","difficulty":"medium","ar":"ما أعمق نقطة في محيطات العالم؟","en":"What is the deepest point in Earth's oceans?","optionsAr":["خندق ماريانا","خندق تونغا","خندق بورتوريكو","خندق جاوة"],"optionsEn":["Mariana Trench","Tonga Trench","Puerto Rico Trench","Java Trench"],"correct":0},{"id":"geo13","category":"geography","difficulty":"medium","ar":"ما الدولة الوحيدة التي تقع في قارتين ويمر بها خط الاستواء ومدار الجدي؟","en":"Which country lies on both the Equator and the Tropic of Capricorn?","optionsAr":["البرازيل","إندونيسيا","كينيا","أستراليا"],"optionsEn":["Brazil","Indonesia","Kenya","Australia"],"correct":0},{"id":"geo14","category":"geography","difficulty":"medium","ar":"ما عاصمة نيوزيلندا؟","en":"What is the capital of New Zealand?","optionsAr":["أوكلاند","ويلينغتون","كرايستشيرش","هاميلتون"],"optionsEn":["Auckland","Wellington","Christchurch","Hamilton"],"correct":1},{"id":"geo15","category":"geography","difficulty":"medium","ar":"أي نهر يمر بمدينة بغداد؟","en":"Which river flows through Baghdad?","optionsAr":["الفرات","دجلة","النيل","الأردن"],"optionsEn":["Euphrates","Tigris","Nile","Jordan"],"correct":1},{"id":"geo16","category":"geography","difficulty":"hard","ar":"ما أصغر دولة في العالم من حيث المساحة؟","en":"What is the smallest country in the world by area?","optionsAr":["موناكو","الفاتيكان","سان مارينو","ليختنشتاين"],"optionsEn":["Monaco","Vatican City","San Marino","Liechtenstein"],"correct":1},{"id":"geo17","category":"geography","difficulty":"hard","ar":"ما عاصمة منغوليا؟","en":"What is the capital of Mongolia?","optionsAr":["أستانا","أولان باتور","بيشكيك","دوشنبه"],"optionsEn":["Astana","Ulaanbaatar","Bishkek","Dushanbe"],"correct":1},{"id":"geo18","category":"geography","difficulty":"hard","ar":"أي دولة لديها أطول ساحل في العالم؟","en":"Which country has the longest coastline?","optionsAr":["روسيا","أستراليا","كندا","إندونيسيا"],"optionsEn":["Russia","Australia","Canada","Indonesia"],"correct":2},{"id":"geo19","category":"geography","difficulty":"hard","ar":"ما المضيق الذي يفصل بين إسبانيا والمغرب؟","en":"Which strait separates Spain from Morocco?","optionsAr":["مضيق جبل طارق","مضيق البوسفور","مضيق ملقا","مضيق هرمز"],"optionsEn":["Strait of Gibraltar","Bosphorus","Strait of Malacca","Strait of Hormuz"],"correct":0},{"id":"geo20","category":"geography","difficulty":"hard","ar":"ما أعلى شلال في العالم؟","en":"What is the tallest waterfall in the world?","optionsAr":["نياغارا","فيكتوريا","آنخل","إغوازو"],"optionsEn":["Niagara","Victoria","Angel","Iguazu"],"correct":2},{"id":"sci01","category":"science","difficulty":"easy","ar":"ما الرمز الكيميائي للماء؟","en":"What is the chemical formula of water?","optionsAr":["CO2","H2O","O2","NaCl"],"optionsEn":["CO2","H2O","O2","NaCl"],"correct":1},{"id":"sci02","category":"science","difficulty":"easy","ar":"ما أكبر كوكب في المجموعة الشمسية؟","en":"What is the largest planet in the solar system?","optionsAr":["زحل","المريخ","المشتري","نبتون"],"optionsEn":["Saturn","Mars","Jupiter","Neptune"],"correct":2},{"id":"sci03","category":"science","difficulty":"easy","ar":"ما الكوكب الملقب بالكوكب الأحمر؟","en":"Which planet is called the Red Planet?","optionsAr":["الزهرة","المريخ","عطارد","زحل"],"optionsEn":["Venus","Mars","Mercury","Saturn"],"correct":1},{"id":"sci04","category":"science","difficulty":"easy","ar":"عند أي درجة يغلي الماء عند مستوى سطح البحر؟","en":"At what temperature does water boil at sea level?","optionsAr":["90°","100°","110°","120°"],"optionsEn":["90°C","100°C","110°C","120°C"],"correct":1},{"id":"sci05","category":"science","difficulty":"easy","ar":"ما الغاز الذي نتنفسه للبقاء على قيد الحياة؟","en":"Which gas do we breathe to stay alive?","optionsAr":["ثاني أكسيد الكربون","الأكسجين","النيتروجين","الهيدروجين"],"optionsEn":["Carbon dioxide","Oxygen","Nitrogen","Hydrogen"],"correct":1},{"id":"sci06","category":"science","difficulty":"easy","ar":"كم عدد أرجل العنكبوت؟","en":"How many legs does a spider have?","optionsAr":["6","8","10","12"],"optionsEn":["6","8","10","12"],"correct":1},{"id":"sci07","category":"science","difficulty":"easy","ar":"ما أقرب نجم إلى الأرض؟","en":"What is the closest star to Earth?","optionsAr":["الشمس","نجم الشمال","سيريوس","القمر"],"optionsEn":["The Sun","North Star","Sirius","The Moon"],"correct":0},{"id":"sci08","category":"science","difficulty":"medium","ar":"ما الرمز الكيميائي للذهب؟","en":"What is the chemical symbol for gold?","optionsAr":["Ag","Au","Fe","Pb"],"optionsEn":["Ag","Au","Fe","Pb"],"correct":1},{"id":"sci09","category":"science","difficulty":"medium","ar":"ما العضو الذي يضخ الدم في الجسم؟","en":"Which organ pumps blood around the body?","optionsAr":["الكبد","القلب","الرئة","الكلى"],"optionsEn":["Liver","Heart","Lung","Kidney"],"correct":1},{"id":"sci10","category":"science","difficulty":"medium","ar":"كم عدد عظام جسم الإنسان البالغ تقريباً؟","en":"About how many bones are in an adult human body?","optionsAr":["106","206","306","406"],"optionsEn":["106","206","306","406"],"correct":1},{"id":"sci11","category":"science","difficulty":"medium","ar":"ما سرعة الضوء تقريباً في الثانية؟","en":"About how fast does light travel per second?","optionsAr":["300 ألف كم","30 ألف كم","3 آلاف كم","مليون كم"],"optionsEn":["300,000 km","30,000 km","3,000 km","1,000,000 km"],"correct":0},{"id":"sci12","category":"science","difficulty":"medium","ar":"أي كوكب لديه حلقات مشهورة حوله؟","en":"Which planet is famous for its rings?","optionsAr":["المريخ","زحل","الزهرة","عطارد"],"optionsEn":["Mars","Saturn","Venus","Mercury"],"correct":1},{"id":"sci13","category":"science","difficulty":"medium","ar":"ما وحدة قياس القوة؟","en":"What is the unit of force?","optionsAr":["الواط","النيوتن","الجول","الأمبير"],"optionsEn":["Watt","Newton","Joule","Ampere"],"correct":1},{"id":"sci14","category":"science","difficulty":"medium","ar":"ما الغاز الذي تمتصه النباتات لصنع غذائها؟","en":"Which gas do plants absorb to make food?","optionsAr":["الأكسجين","النيتروجين","ثاني أكسيد الكربون","الهيدروجين"],"optionsEn":["Oxygen","Nitrogen","Carbon dioxide","Hydrogen"],"correct":2},{"id":"sci15","category":"science","difficulty":"medium","ar":"ما أصغر وحدة في المادة تحتفظ بخصائص العنصر؟","en":"What is the smallest unit of an element?","optionsAr":["الجزيء","الذرة","الخلية","البروتون"],"optionsEn":["Molecule","Atom","Cell","Proton"],"correct":1},{"id":"sci16","category":"science","difficulty":"hard","ar":"ما العنصر الأكثر وفرة في الكون؟","en":"What is the most abundant element in the universe?","optionsAr":["الأكسجين","الكربون","الهيدروجين","الهيليوم"],"optionsEn":["Oxygen","Carbon","Hydrogen","Helium"],"correct":2},{"id":"sci17","category":"science","difficulty":"hard","ar":"كم تستغرق أشعة الشمس للوصول إلى الأرض تقريباً؟","en":"About how long does sunlight take to reach Earth?","optionsAr":["8 ثوانٍ","8 دقائق","80 دقيقة","8 ساعات"],"optionsEn":["8 seconds","8 minutes","80 minutes","8 hours"],"correct":1},{"id":"sci18","category":"science","difficulty":"hard","ar":"ما اسم العملية التي تصنع بها النباتات غذاءها؟","en":"What is the process plants use to make food called?","optionsAr":["التنفس","البناء الضوئي","التخمر","التبخر"],"optionsEn":["Respiration","Photosynthesis","Fermentation","Evaporation"],"correct":1},{"id":"sci19","category":"science","difficulty":"hard","ar":"أي جسيم يحمل شحنة كهربائية سالبة؟","en":"Which particle carries a negative electric charge?","optionsAr":["البروتون","النيوترون","الإلكترون","الفوتون"],"optionsEn":["Proton","Neutron","Electron","Photon"],"correct":2},{"id":"sci20","category":"science","difficulty":"hard","ar":"ما درجة حرارة الصفر المطلق بالدرجة المئوية؟","en":"What is absolute zero in Celsius?","optionsAr":["-100°","-273°","-373°","0°"],"optionsEn":["-100°C","-273°C","-373°C","0°C"],"correct":1},{"id":"his01","category":"history","difficulty":"easy","ar":"من أول إنسان مشى على القمر؟","en":"Who was the first person to walk on the Moon?","optionsAr":["يوري غاغارين","نيل أرمسترونغ","باز ألدرين","مايكل كولينز"],"optionsEn":["Yuri Gagarin","Neil Armstrong","Buzz Aldrin","Michael Collins"],"correct":1},{"id":"his02","category":"history","difficulty":"easy","ar":"في أي بلد بنيت الأهرامات الشهيرة؟","en":"In which country were the famous pyramids built?","optionsAr":["المكسيك","مصر","الصين","بيرو"],"optionsEn":["Mexico","Egypt","China","Peru"],"correct":1},{"id":"his03","category":"history","difficulty":"easy","ar":"من رسم لوحة الموناليزا؟","en":"Who painted the Mona Lisa?","optionsAr":["بيكاسو","ليوناردو دافنشي","فان غوخ","رامبرانت"],"optionsEn":["Picasso","Leonardo da Vinci","Van Gogh","Rembrandt"],"correct":1},{"id":"his04","category":"history","difficulty":"easy","ar":"ما السفينة الشهيرة التي غرقت عام 1912؟","en":"Which famous ship sank in 1912?","optionsAr":["لوسيتانيا","تيتانيك","كوين ماري","بيسمارك"],"optionsEn":["Lusitania","Titanic","Queen Mary","Bismarck"],"correct":1},{"id":"his05","category":"history","difficulty":"easy","ar":"أي حضارة بنت الكولوسيوم؟","en":"Which civilization built the Colosseum?","optionsAr":["اليونان","الرومان","الفرس","الفايكنغ"],"optionsEn":["Greeks","Romans","Persians","Vikings"],"correct":1},{"id":"his06","category":"history","difficulty":"easy","ar":"في أي عام هبط الإنسان على القمر أول مرة؟","en":"In which year did humans first land on the Moon?","optionsAr":["1959","1969","1979","1989"],"optionsEn":["1959","1969","1979","1989"],"correct":1},{"id":"his07","category":"history","difficulty":"easy","ar":"ما أقدم جامعة في العالم ما تزال تعمل؟","en":"What is the oldest university still operating?","optionsAr":["أكسفورد","القرويين","بولونيا","الأزهر"],"optionsEn":["Oxford","Al-Qarawiyyin","Bologna","Al-Azhar"],"correct":1},{"id":"his08","category":"history","difficulty":"medium","ar":"متى افتتحت قناة السويس؟","en":"When was the Suez Canal opened?","optionsAr":["1769","1869","1969","1901"],"optionsEn":["1769","1869","1969","1901"],"correct":1},{"id":"his09","category":"history","difficulty":"medium","ar":"من أول من طار بطائرة بمحرك؟","en":"Who made the first powered airplane flight?","optionsAr":["الأخوان رايت","تشارلز ليندبرغ","أميليا إيرهارت","لويس بليريو"],"optionsEn":["Wright brothers","Charles Lindbergh","Amelia Earhart","Louis Blériot"],"correct":0},{"id":"his10","category":"history","difficulty":"medium","ar":"في أي عام سقط جدار برلين؟","en":"In which year did the Berlin Wall fall?","optionsAr":["1979","1989","1999","1969"],"optionsEn":["1979","1989","1999","1969"],"correct":1},{"id":"his11","category":"history","difficulty":"medium","ar":"من القائد الذي أسس مدينة بغداد؟","en":"Which caliph founded Baghdad?","optionsAr":["هارون الرشيد","أبو جعفر المنصور","المأمون","عمر بن الخطاب"],"optionsEn":["Harun al-Rashid","Abu Jaafar al-Mansur","Al-Ma'mun","Umar ibn al-Khattab"],"correct":1},{"id":"his12","category":"history","difficulty":"medium","ar":"متى بني برج إيفل؟","en":"When was the Eiffel Tower completed?","optionsAr":["1789","1889","1989","1939"],"optionsEn":["1789","1889","1989","1939"],"correct":1},{"id":"his13","category":"history","difficulty":"medium","ar":"أي إمبراطورية بنت سور الصين العظيم بصورته المعروفة؟","en":"Which dynasty built the Great Wall of China as we know it?","optionsAr":["هان","مينغ","تشينغ","تانغ"],"optionsEn":["Han","Ming","Qing","Tang"],"correct":1},{"id":"his14","category":"history","difficulty":"medium","ar":"من أول امرأة تفوز بجائزة نوبل؟","en":"Who was the first woman to win a Nobel Prize?","optionsAr":["ماري كوري","روزاليند فرانكلين","آدا لوفلايس","فلورنس نايتينغيل"],"optionsEn":["Marie Curie","Rosalind Franklin","Ada Lovelace","Florence Nightingale"],"correct":0},{"id":"his15","category":"history","difficulty":"medium","ar":"في أي عام اكتشفت مقبرة توت عنخ آمون؟","en":"In which year was Tutankhamun's tomb discovered?","optionsAr":["1822","1922","2022","1722"],"optionsEn":["1822","1922","2022","1722"],"correct":1},{"id":"his16","category":"history","difficulty":"hard","ar":"من وضع أسس علم الجبر؟","en":"Who founded algebra as a discipline?","optionsAr":["ابن سينا","الخوارزمي","ابن الهيثم","البيروني"],"optionsEn":["Ibn Sina","Al-Khwarizmi","Ibn al-Haytham","Al-Biruni"],"correct":1},{"id":"his17","category":"history","difficulty":"hard","ar":"في أي عام بدأت الحرب العالمية الأولى؟","en":"In which year did World War I begin?","optionsAr":["1904","1914","1924","1939"],"optionsEn":["1904","1914","1924","1939"],"correct":1},{"id":"his18","category":"history","difficulty":"hard","ar":"ما أول قمر صناعي أطلق إلى الفضاء؟","en":"What was the first artificial satellite?","optionsAr":["إكسبلورر 1","سبوتنيك 1","فانغارد","تلستار"],"optionsEn":["Explorer 1","Sputnik 1","Vanguard","Telstar"],"correct":1},{"id":"his19","category":"history","difficulty":"hard","ar":"من أول من وضع خريطة دقيقة للعالم في العصر الذهبي الإسلامي؟","en":"Who drew a famous early world map in the Islamic Golden Age?","optionsAr":["الإدريسي","ابن بطوطة","المسعودي","ياقوت الحموي"],"optionsEn":["Al-Idrisi","Ibn Battuta","Al-Masudi","Yaqut al-Hamawi"],"correct":0},{"id":"his20","category":"history","difficulty":"hard","ar":"في أي عام تأسست الأمم المتحدة؟","en":"In which year was the United Nations founded?","optionsAr":["1919","1945","1955","1965"],"optionsEn":["1919","1945","1955","1965"],"correct":1},{"id":"spo01","category":"sports","difficulty":"easy","ar":"كم لاعباً في فريق كرة القدم داخل الملعب؟","en":"How many players does a football team field?","optionsAr":["9","10","11","12"],"optionsEn":["9","10","11","12"],"correct":2},{"id":"spo02","category":"sports","difficulty":"easy","ar":"كل كم سنة تقام الألعاب الأولمبية الصيفية؟","en":"How often are the Summer Olympics held?","optionsAr":["كل سنتين","كل 4 سنوات","كل 5 سنوات","كل 3 سنوات"],"optionsEn":["Every 2 years","Every 4 years","Every 5 years","Every 3 years"],"correct":1},{"id":"spo03","category":"sports","difficulty":"easy","ar":"في أي رياضة يستخدم مصطلح «ضربة قاضية»؟","en":"In which sport is a 'knockout' used?","optionsAr":["التنس","الملاكمة","الغولف","السباحة"],"optionsEn":["Tennis","Boxing","Golf","Swimming"],"correct":1},{"id":"spo04","category":"sports","difficulty":"easy","ar":"كم عدد حلقات الشعار الأولمبي؟","en":"How many rings are in the Olympic logo?","optionsAr":["4","5","6","7"],"optionsEn":["4","5","6","7"],"correct":1},{"id":"spo05","category":"sports","difficulty":"easy","ar":"ما الرياضة التي تلعب بكرة برتقالية وسلة؟","en":"Which sport uses an orange ball and a hoop?","optionsAr":["كرة اليد","كرة السلة","الكرة الطائرة","البيسبول"],"optionsEn":["Handball","Basketball","Volleyball","Baseball"],"correct":1},{"id":"spo06","category":"sports","difficulty":"easy","ar":"كم دقيقة مدة مباراة كرة القدم الأصلية؟","en":"How long is a standard football match?","optionsAr":["80 دقيقة","90 دقيقة","100 دقيقة","60 دقيقة"],"optionsEn":["80 minutes","90 minutes","100 minutes","60 minutes"],"correct":1},{"id":"spo07","category":"sports","difficulty":"easy","ar":"في أي بلد نشأت رياضة الجودو؟","en":"In which country did judo originate?","optionsAr":["الصين","اليابان","كوريا","تايلاند"],"optionsEn":["China","Japan","Korea","Thailand"],"correct":1},{"id":"spo08","category":"sports","difficulty":"medium","ar":"أي منتخب فاز بأول كأس عالم لكرة القدم عام 1930؟","en":"Which team won the first FIFA World Cup in 1930?","optionsAr":["البرازيل","الأوروغواي","الأرجنتين","إيطاليا"],"optionsEn":["Brazil","Uruguay","Argentina","Italy"],"correct":1},{"id":"spo09","category":"sports","difficulty":"medium","ar":"كم طول سباق الماراثون تقريباً؟","en":"About how long is a marathon?","optionsAr":["26 كم","42 كم","32 كم","52 كم"],"optionsEn":["26 km","42 km","32 km","52 km"],"correct":1},{"id":"spo10","category":"sports","difficulty":"medium","ar":"في أي رياضة يتنافس اللاعبون على كأس ديفيز؟","en":"In which sport is the Davis Cup contested?","optionsAr":["الغولف","التنس","الكريكيت","الرجبي"],"optionsEn":["Golf","Tennis","Cricket","Rugby"],"correct":1},{"id":"spo11","category":"sports","difficulty":"medium","ar":"كم عدد لاعبي فريق كرة السلة داخل الملعب؟","en":"How many basketball players are on court per team?","optionsAr":["4","5","6","7"],"optionsEn":["4","5","6","7"],"correct":1},{"id":"spo12","category":"sports","difficulty":"medium","ar":"أي دولة استضافت أولمبياد 2016؟","en":"Which country hosted the 2016 Olympics?","optionsAr":["الصين","البرازيل","بريطانيا","اليابان"],"optionsEn":["China","Brazil","UK","Japan"],"correct":1},{"id":"spo13","category":"sports","difficulty":"medium","ar":"ما أسرع سباق سباحة من حيث الأسلوب عادة؟","en":"Which swimming stroke is generally the fastest?","optionsAr":["الصدر","الظهر","الحرة","الفراشة"],"optionsEn":["Breaststroke","Backstroke","Freestyle","Butterfly"],"correct":2},{"id":"spo14","category":"sports","difficulty":"medium","ar":"كم حفرة في جولة الغولف القياسية؟","en":"How many holes are in a standard golf round?","optionsAr":["9","18","12","24"],"optionsEn":["9","18","12","24"],"correct":1},{"id":"spo15","category":"sports","difficulty":"medium","ar":"في أي عام أقيمت أول ألعاب أولمبية حديثة؟","en":"In which year were the first modern Olympics held?","optionsAr":["1896","1900","1924","1869"],"optionsEn":["1896","1900","1924","1869"],"correct":0},{"id":"spo16","category":"sports","difficulty":"hard","ar":"أي منتخب فاز بكأس العالم لكرة القدم أكثر مرة؟","en":"Which country has won the FIFA World Cup most often?","optionsAr":["ألمانيا","البرازيل","الأرجنتين","إيطاليا"],"optionsEn":["Germany","Brazil","Argentina","Italy"],"correct":1},{"id":"spo17","category":"sports","difficulty":"hard","ar":"كم يبلغ ارتفاع سلة كرة السلة عن الأرض؟","en":"How high is a basketball hoop?","optionsAr":["2.75 م","3.05 م","3.25 م","2.95 م"],"optionsEn":["2.75 m","3.05 m","3.25 m","2.95 m"],"correct":1},{"id":"spo18","category":"sports","difficulty":"hard","ar":"من أول عداء كسر حاجز الأربع دقائق في سباق الميل؟","en":"Who first ran a mile in under four minutes?","optionsAr":["روجر بانيستر","سيباستيان كو","هشام الكروج","نور الدين مرسلي"],"optionsEn":["Roger Bannister","Sebastian Coe","Hicham El Guerrouj","Noureddine Morceli"],"correct":0},{"id":"spo19","category":"sports","difficulty":"hard","ar":"في أي رياضة تمنح جائزة «الكرة الذهبية»؟","en":"In which sport is the Ballon d'Or awarded?","optionsAr":["كرة السلة","كرة القدم","التنس","الفورمولا 1"],"optionsEn":["Basketball","Football","Tennis","Formula 1"],"correct":1},{"id":"spo20","category":"sports","difficulty":"hard","ar":"كم عدد أشواط مباراة الكرة الطائرة للفوز بالمباراة؟","en":"How many sets must a volleyball team win to take the match?","optionsAr":["2","3","4","5"],"optionsEn":["2","3","4","5"],"correct":1},{"id":"art01","category":"arts","difficulty":"easy","ar":"من كتب مسرحية «روميو وجولييت»؟","en":"Who wrote Romeo and Juliet?","optionsAr":["تشارلز ديكنز","ويليام شكسبير","جين أوستن","مارك توين"],"optionsEn":["Charles Dickens","William Shakespeare","Jane Austen","Mark Twain"],"correct":1},{"id":"art02","category":"arts","difficulty":"easy","ar":"كم عدد أوتار الغيتار القياسي؟","en":"How many strings does a standard guitar have?","optionsAr":["4","5","6","7"],"optionsEn":["4","5","6","7"],"correct":2},{"id":"art03","category":"arts","difficulty":"easy","ar":"من مؤلف رواية «البؤساء»؟","en":"Who wrote Les Misérables?","optionsAr":["فيكتور هوغو","ألكسندر دوما","إميل زولا","بلزاك"],"optionsEn":["Victor Hugo","Alexandre Dumas","Émile Zola","Balzac"],"correct":0},{"id":"art04","category":"arts","difficulty":"easy","ar":"ما الآلة الموسيقية ذات المفاتيح السوداء والبيضاء؟","en":"Which instrument has black and white keys?","optionsAr":["الكمان","البيانو","العود","الناي"],"optionsEn":["Violin","Piano","Oud","Flute"],"correct":1},{"id":"art05","category":"arts","difficulty":"easy","ar":"من رسم لوحة «ليلة النجوم»؟","en":"Who painted The Starry Night?","optionsAr":["كلود مونيه","فينسنت فان غوخ","بابلو بيكاسو","سلفادور دالي"],"optionsEn":["Claude Monet","Vincent van Gogh","Pablo Picasso","Salvador Dalí"],"correct":1},{"id":"art06","category":"arts","difficulty":"easy","ar":"ما لون ينتج عن خلط الأزرق والأصفر؟","en":"What color do blue and yellow make?","optionsAr":["بنفسجي","أخضر","برتقالي","بني"],"optionsEn":["Purple","Green","Orange","Brown"],"correct":1},{"id":"art07","category":"arts","difficulty":"easy","ar":"من الشاعر صاحب «المعلقة» التي تبدأ بـ«قفا نبك»؟","en":"Which poet wrote the ode beginning 'Qifa nabki'?","optionsAr":["عنترة بن شداد","امرؤ القيس","زهير بن أبي سلمى","طرفة بن العبد"],"optionsEn":["Antarah ibn Shaddad","Imru' al-Qais","Zuhayr ibn Abi Sulma","Tarfah ibn al-Abd"],"correct":1},{"id":"art08","category":"arts","difficulty":"medium","ar":"من مؤلف سيمفونية «نشيد الفرح»؟","en":"Who composed the 'Ode to Joy' symphony?","optionsAr":["موزارت","بيتهوفن","باخ","شوبان"],"optionsEn":["Mozart","Beethoven","Bach","Chopin"],"correct":1},{"id":"art09","category":"arts","difficulty":"medium","ar":"ما أقدم ملحمة أدبية معروفة؟","en":"What is the oldest known epic poem?","optionsAr":["الإلياذة","ملحمة جلجامش","الأوديسة","الإنيادة"],"optionsEn":["Iliad","Epic of Gilgamesh","Odyssey","Aeneid"],"correct":1},{"id":"art10","category":"arts","difficulty":"medium","ar":"من كتب «ألف ليلة وليلة»؟","en":"Who wrote One Thousand and One Nights?","optionsAr":["مؤلف واحد معروف","حكايات شعبية جمعت عبر قرون","ابن خلدون","الجاحظ"],"optionsEn":["A single known author","Folk tales collected over centuries","Ibn Khaldun","Al-Jahiz"],"correct":1},{"id":"art11","category":"arts","difficulty":"medium","ar":"أي فنان اشتهر بالمدرسة التكعيبية؟","en":"Which artist is famous for Cubism?","optionsAr":["بيكاسو","ماتيس","رينوار","ديغا"],"optionsEn":["Picasso","Matisse","Renoir","Degas"],"correct":0},{"id":"art12","category":"arts","difficulty":"medium","ar":"من مؤلف رواية «مئة عام من العزلة»؟","en":"Who wrote One Hundred Years of Solitude?","optionsAr":["خورخي لويس بورخيس","غابرييل غارسيا ماركيز","بابلو نيرودا","إيزابيل الليندي"],"optionsEn":["Jorge Luis Borges","Gabriel García Márquez","Pablo Neruda","Isabel Allende"],"correct":1},{"id":"art13","category":"arts","difficulty":"medium","ar":"كم عدد سيمفونيات بيتهوفن؟","en":"How many symphonies did Beethoven compose?","optionsAr":["7","9","5","12"],"optionsEn":["7","9","5","12"],"correct":1},{"id":"art14","category":"arts","difficulty":"medium","ar":"من الشاعر العربي الملقب بـ«شاعر النيل»؟","en":"Which Arab poet is known as the 'Poet of the Nile'?","optionsAr":["أحمد شوقي","حافظ إبراهيم","نزار قباني","محمود درويش"],"optionsEn":["Ahmed Shawqi","Hafez Ibrahim","Nizar Qabbani","Mahmoud Darwish"],"correct":1},{"id":"art15","category":"arts","difficulty":"medium","ar":"ما اسم الخط العربي الذي يكتب به المصحف عادة؟","en":"Which Arabic script is traditionally used for the Quran?","optionsAr":["الديواني","النسخ","الرقعة","الكوفي"],"optionsEn":["Diwani","Naskh","Ruq'ah","Kufic"],"correct":1},{"id":"art16","category":"arts","difficulty":"hard","ar":"من مؤلف أوبرا «عايدة»؟","en":"Who composed the opera Aida?","optionsAr":["فيردي","بوتشيني","روسيني","فاغنر"],"optionsEn":["Verdi","Puccini","Rossini","Wagner"],"correct":0},{"id":"art17","category":"arts","difficulty":"hard","ar":"أي رواية تبدأ بعبارة «كان يا ما كان» بالإنجليزية «Call me Ishmael»؟","en":"Which novel begins with 'Call me Ishmael'?","optionsAr":["موبي ديك","القلب الواشي","هكلبيري فين","البيت الكئيب"],"optionsEn":["Moby-Dick","The Tell-Tale Heart","Huckleberry Finn","Bleak House"],"correct":0},{"id":"art18","category":"arts","difficulty":"hard","ar":"من رسم سقف كنيسة سيستين؟","en":"Who painted the Sistine Chapel ceiling?","optionsAr":["رافائيل","مايكل أنجلو","ليوناردو دافنشي","بوتيتشيلي"],"optionsEn":["Raphael","Michelangelo","Leonardo da Vinci","Botticelli"],"correct":1},{"id":"art19","category":"arts","difficulty":"hard","ar":"ما أول فيلم رسوم متحركة طويل من ديزني؟","en":"What was Disney's first animated feature film?","optionsAr":["بينوكيو","سنو وايت","بامبي","سندريلا"],"optionsEn":["Pinocchio","Snow White","Bambi","Cinderella"],"correct":1},{"id":"art20","category":"arts","difficulty":"hard","ar":"من مؤلف «المقدمة» في علم الاجتماع؟","en":"Who wrote the Muqaddimah?","optionsAr":["ابن خلدون","الغزالي","ابن رشد","الفارابي"],"optionsEn":["Ibn Khaldun","Al-Ghazali","Ibn Rushd","Al-Farabi"],"correct":0},{"id":"nat01","category":"nature","difficulty":"easy","ar":"ما أسرع حيوان بري؟","en":"What is the fastest land animal?","optionsAr":["الأسد","الحصان","الفهد","الغزال"],"optionsEn":["Lion","Horse","Cheetah","Gazelle"],"correct":2},{"id":"nat02","category":"nature","difficulty":"easy","ar":"ما أكبر حيوان ثديي في العالم؟","en":"What is the largest mammal in the world?","optionsAr":["الفيل","الحوت الأزرق","الزرافة","فرس النهر"],"optionsEn":["Elephant","Blue whale","Giraffe","Hippo"],"correct":1},{"id":"nat03","category":"nature","difficulty":"easy","ar":"كم قلباً لدى الأخطبوط؟","en":"How many hearts does an octopus have?","optionsAr":["1","2","3","4"],"optionsEn":["1","2","3","4"],"correct":2},{"id":"nat04","category":"nature","difficulty":"easy","ar":"ما الطائر الذي لا يستطيع الطيران ويعيش في القطب الجنوبي؟","en":"Which flightless bird lives in Antarctica?","optionsAr":["النعامة","البطريق","الكيوي","الإيمو"],"optionsEn":["Ostrich","Penguin","Kiwi","Emu"],"correct":1},{"id":"nat05","category":"nature","difficulty":"easy","ar":"ماذا تأكل الباندا العملاقة بشكل رئيسي؟","en":"What does the giant panda mainly eat?","optionsAr":["السمك","الخيزران","الحشرات","الفاكهة"],"optionsEn":["Fish","Bamboo","Insects","Fruit"],"correct":1},{"id":"nat06","category":"nature","difficulty":"easy","ar":"ما الحيوان الملقب بسفينة الصحراء؟","en":"Which animal is called the ship of the desert?","optionsAr":["الحصان","الجمل","الحمار","الغزال"],"optionsEn":["Horse","Camel","Donkey","Gazelle"],"correct":1},{"id":"nat07","category":"nature","difficulty":"easy","ar":"كم يوماً تستغرق الأرض للدوران حول الشمس؟","en":"How many days does Earth take to orbit the Sun?","optionsAr":["300","365","400","30"],"optionsEn":["300","365","400","30"],"correct":1},{"id":"nat08","category":"nature","difficulty":"medium","ar":"ما أكبر طائر في العالم؟","en":"What is the largest bird in the world?","optionsAr":["النسر","النعامة","القطرس","البجع"],"optionsEn":["Eagle","Ostrich","Albatross","Pelican"],"correct":1},{"id":"nat09","category":"nature","difficulty":"medium","ar":"أي حيوان لديه أطول عمر معروف بين الثدييات البرية؟","en":"Which land mammal is known for the longest lifespan?","optionsAr":["الفيل","السلحفاة العملاقة","الحصان","الإنسان"],"optionsEn":["Elephant","Giant tortoise","Horse","Human"],"correct":0},{"id":"nat10","category":"nature","difficulty":"medium","ar":"ما اسم صغير الضفدع؟","en":"What is a baby frog called?","optionsAr":["شرغوف","جرو","حمل","عجل"],"optionsEn":["Tadpole","Puppy","Lamb","Calf"],"correct":0},{"id":"nat11","category":"nature","difficulty":"medium","ar":"أي شجرة تنتج الزيتون؟","en":"Which tree produces olives?","optionsAr":["النخيل","الزيتون","التين","الرمان"],"optionsEn":["Palm","Olive","Fig","Pomegranate"],"correct":1},{"id":"nat12","category":"nature","difficulty":"medium","ar":"ما الحيوان الوحيد الثديي القادر على الطيران؟","en":"What is the only flying mammal?","optionsAr":["السنجاب الطائر","الخفاش","البومة","الغراب"],"optionsEn":["Flying squirrel","Bat","Owl","Crow"],"correct":1},{"id":"nat13","category":"nature","difficulty":"medium","ar":"كم عدد أجنحة النحلة؟","en":"How many wings does a bee have?","optionsAr":["2","4","6","8"],"optionsEn":["2","4","6","8"],"correct":1},{"id":"nat14","category":"nature","difficulty":"medium","ar":"ما أطول حيوان بري؟","en":"What is the tallest land animal?","optionsAr":["الفيل","الزرافة","الحصان","الجمل"],"optionsEn":["Elephant","Giraffe","Horse","Camel"],"correct":1},{"id":"nat15","category":"nature","difficulty":"medium","ar":"أي سمكة تشتهر بقدرتها على الانتفاخ عند الخطر؟","en":"Which fish inflates when threatened?","optionsAr":["سمكة المهرج","السمكة المنتفخة","القرش","التونة"],"optionsEn":["Clownfish","Pufferfish","Shark","Tuna"],"correct":1},{"id":"nat16","category":"nature","difficulty":"hard","ar":"ما الحيوان صاحب أقوى عضة بين الثدييات البرية؟","en":"Which land mammal has the strongest bite?","optionsAr":["الأسد","فرس النهر","الضبع","الدب القطبي"],"optionsEn":["Lion","Hippo","Hyena","Polar bear"],"correct":1},{"id":"nat17","category":"nature","difficulty":"hard","ar":"كم سنة يعيش شجر الزيتون تقريباً في أقصى عمره؟","en":"About how long can an olive tree live?","optionsAr":["100 سنة","أكثر من 1000 سنة","50 سنة","300 سنة"],"optionsEn":["100 years","Over 1,000 years","50 years","300 years"],"correct":1},{"id":"nat18","category":"nature","difficulty":"hard","ar":"ما أصغر طائر في العالم؟","en":"What is the smallest bird in the world?","optionsAr":["العصفور","الطنان النحلي","الكناري","الحسون"],"optionsEn":["Sparrow","Bee hummingbird","Canary","Goldfinch"],"correct":1},{"id":"nat19","category":"nature","difficulty":"hard","ar":"أي حيوان يغير لونه ليندمج مع محيطه؟","en":"Which animal changes color to blend in?","optionsAr":["الحرباء","الضفدع","الثعلب","البومة"],"optionsEn":["Chameleon","Frog","Fox","Owl"],"correct":0},{"id":"nat20","category":"nature","difficulty":"hard","ar":"ما اسم مجموعة الذئاب؟","en":"What is a group of wolves called?","optionsAr":["قطيع","سرب","عصابة","فريق"],"optionsEn":["Pack","Flock","Gang","Team"],"correct":0},{"id":"tec01","category":"technology","difficulty":"easy","ar":"ماذا يعني اختصار WWW؟","en":"What does WWW stand for?","optionsAr":["شبكة الويب العالمية","نظام النوافذ العالمي","شبكة لاسلكية واسعة","ويب الكلمات العالمية"],"optionsEn":["World Wide Web","World Window System","Wide Wireless Web","World Word Web"],"correct":0},{"id":"tec02","category":"technology","difficulty":"easy","ar":"كم بت في البايت الواحد؟","en":"How many bits are in a byte?","optionsAr":["4","8","16","32"],"optionsEn":["4","8","16","32"],"correct":1},{"id":"tec03","category":"technology","difficulty":"easy","ar":"من الشركة التي تصنع هواتف آيفون؟","en":"Which company makes the iPhone?","optionsAr":["سامسونغ","آبل","غوغل","هواوي"],"optionsEn":["Samsung","Apple","Google","Huawei"],"correct":1},{"id":"tec04","category":"technology","difficulty":"easy","ar":"ما وحدة قياس سعة التخزين الأكبر؟","en":"Which is the largest storage unit?","optionsAr":["كيلوبايت","ميغابايت","غيغابايت","تيرابايت"],"optionsEn":["Kilobyte","Megabyte","Gigabyte","Terabyte"],"correct":3},{"id":"tec05","category":"technology","difficulty":"easy","ar":"ماذا يرمز اختصار CPU؟","en":"What does CPU stand for?","optionsAr":["وحدة المعالجة المركزية","وحدة الطاقة المركزية","برنامج الحاسوب الموحد","وحدة الطباعة المركزية"],"optionsEn":["Central Processing Unit","Central Power Unit","Computer Program Unit","Central Printing Unit"],"correct":0},{"id":"tec06","category":"technology","difficulty":"easy","ar":"أي لغة تستخدم لتنسيق صفحات الويب؟","en":"Which language styles web pages?","optionsAr":["HTML","CSS","SQL","PHP"],"optionsEn":["HTML","CSS","SQL","PHP"],"correct":1},{"id":"tec07","category":"technology","difficulty":"easy","ar":"من مؤسس شركة مايكروسوفت مع بول ألين؟","en":"Who co-founded Microsoft with Paul Allen?","optionsAr":["ستيف جوبز","بيل غيتس","إيلون ماسك","جيف بيزوس"],"optionsEn":["Steve Jobs","Bill Gates","Elon Musk","Jeff Bezos"],"correct":1},{"id":"tec08","category":"technology","difficulty":"medium","ar":"في أي عام أطلق أول آيفون؟","en":"In which year was the first iPhone released?","optionsAr":["2005","2007","2009","2010"],"optionsEn":["2005","2007","2009","2010"],"correct":1},{"id":"tec09","category":"technology","difficulty":"medium","ar":"من مخترع الويب؟","en":"Who invented the World Wide Web?","optionsAr":["بيل غيتس","تيم بيرنرز لي","ستيف جوبز","لينوس تورفالدس"],"optionsEn":["Bill Gates","Tim Berners-Lee","Steve Jobs","Linus Torvalds"],"correct":1},{"id":"tec10","category":"technology","difficulty":"medium","ar":"ماذا يعني اختصار AI؟","en":"What does AI stand for?","optionsAr":["الذكاء الاصطناعي","الإنترنت المتقدم","الواجهة التلقائية","المعلومات التطبيقية"],"optionsEn":["Artificial Intelligence","Advanced Internet","Automatic Interface","Applied Information"],"correct":0},{"id":"tec11","category":"technology","difficulty":"medium","ar":"أي لغة برمجة تشتهر بشعار الثعبان؟","en":"Which programming language has a snake logo?","optionsAr":["جافا","بايثون","روبي","غو"],"optionsEn":["Java","Python","Ruby","Go"],"correct":1},{"id":"tec12","category":"technology","difficulty":"medium","ar":"ما نظام التشغيل مفتوح المصدر الذي طوره لينوس تورفالدس؟","en":"Which open-source OS did Linus Torvalds create?","optionsAr":["ويندوز","لينكس","ماك أو إس","أندرويد"],"optionsEn":["Windows","Linux","macOS","Android"],"correct":1},{"id":"tec13","category":"technology","difficulty":"medium","ar":"كم عدد ألوان شعار غوغل؟","en":"How many colors are in the Google logo?","optionsAr":["3","4","5","6"],"optionsEn":["3","4","5","6"],"correct":1},{"id":"tec14","category":"technology","difficulty":"medium","ar":"ماذا يرمز اختصار GPS؟","en":"What does GPS stand for?","optionsAr":["نظام تحديد المواقع العالمي","نظام المعالجة العامة","خدمة الهاتف العالمية","نظام الصور العالمي"],"optionsEn":["Global Positioning System","General Processing System","Global Phone Service","Global Picture System"],"correct":0},{"id":"tec15","category":"technology","difficulty":"medium","ar":"أي شركة طورت نظام أندرويد أصلاً؟","en":"Which company originally developed Android?","optionsAr":["غوغل","أندرويد إنك","سامسونغ","نوكيا"],"optionsEn":["Google","Android Inc.","Samsung","Nokia"],"correct":1},{"id":"tec16","category":"technology","difficulty":"hard","ar":"في أي عام تأسست شركة غوغل؟","en":"In which year was Google founded?","optionsAr":["1996","1998","2000","2004"],"optionsEn":["1996","1998","2000","2004"],"correct":1},{"id":"tec17","category":"technology","difficulty":"hard","ar":"ما اسم أول حاسوب إلكتروني عام الغرض؟","en":"What was the first general-purpose electronic computer?","optionsAr":["إينياك","يونيفاك","ألتير","كومودور"],"optionsEn":["ENIAC","UNIVAC","Altair","Commodore"],"correct":0},{"id":"tec18","category":"technology","difficulty":"hard","ar":"كم عدد عناوين IPv4 الممكنة تقريباً؟","en":"About how many IPv4 addresses exist?","optionsAr":["4 ملايين","4 مليارات","400 مليون","40 مليار"],"optionsEn":["4 million","4 billion","400 million","40 billion"],"correct":1},{"id":"tec19","category":"technology","difficulty":"hard","ar":"من وضع مفهوم آلة تورينغ؟","en":"Who proposed the Turing machine?","optionsAr":["جون فون نيومان","آلان تورينغ","كلود شانون","تشارلز باباج"],"optionsEn":["John von Neumann","Alan Turing","Claude Shannon","Charles Babbage"],"correct":1},{"id":"tec20","category":"technology","difficulty":"hard","ar":"ما لغة البرمجة التي تعمل أصلاً داخل متصفحات الويب؟","en":"Which language runs natively in web browsers?","optionsAr":["بايثون","جافا سكريبت","جافا","سي شارب"],"optionsEn":["Python","JavaScript","Java","C#"],"correct":1},{"id":"mat01","category":"math","difficulty":"easy","ar":"ما الجذر التربيعي للعدد 144؟","en":"What is the square root of 144?","optionsAr":["11","12","14","16"],"optionsEn":["11","12","14","16"],"correct":1},{"id":"mat02","category":"math","difficulty":"easy","ar":"كم يساوي 15٪ من 200؟","en":"What is 15% of 200?","optionsAr":["20","25","30","35"],"optionsEn":["20","25","30","35"],"correct":2},{"id":"mat03","category":"math","difficulty":"easy","ar":"كم عدد أضلاع الشكل السداسي؟","en":"How many sides does a hexagon have?","optionsAr":["5","6","7","8"],"optionsEn":["5","6","7","8"],"correct":1},{"id":"mat04","category":"math","difficulty":"easy","ar":"ما أصغر عدد أولي؟","en":"What is the smallest prime number?","optionsAr":["1","2","3","5"],"optionsEn":["1","2","3","5"],"correct":1},{"id":"mat05","category":"math","difficulty":"easy","ar":"كم دقيقة في ساعتين ونصف؟","en":"How many minutes are in 2.5 hours?","optionsAr":["120","140","150","160"],"optionsEn":["120","140","150","160"],"correct":2},{"id":"mat06","category":"math","difficulty":"easy","ar":"ما مجموع زوايا المثلث؟","en":"What is the sum of a triangle's angles?","optionsAr":["90°","180°","270°","360°"],"optionsEn":["90°","180°","270°","360°"],"correct":1},{"id":"mat07","category":"math","difficulty":"easy","ar":"كم يساوي 7 × 8؟","en":"What is 7 × 8?","optionsAr":["54","56","64","48"],"optionsEn":["54","56","64","48"],"correct":1},{"id":"mat08","category":"math","difficulty":"medium","ar":"ما العدد التالي في المتتالية: 2، 6، 12، 20، ؟","en":"What is next: 2, 6, 12, 20, ?","optionsAr":["28","30","32","36"],"optionsEn":["28","30","32","36"],"correct":1},{"id":"mat09","category":"math","difficulty":"medium","ar":"إذا كان سعر قميص 80 وخصم 25٪، فكم تدفع؟","en":"A shirt costs 80 with 25% off. What do you pay?","optionsAr":["55","60","65","70"],"optionsEn":["55","60","65","70"],"correct":1},{"id":"mat10","category":"math","difficulty":"medium","ar":"ما قيمة π تقريباً؟","en":"What is π approximately?","optionsAr":["3.14","2.71","1.61","3.41"],"optionsEn":["3.14","2.71","1.61","3.41"],"correct":0},{"id":"mat11","category":"math","difficulty":"medium","ar":"كم عدد أوجه المكعب؟","en":"How many faces does a cube have?","optionsAr":["4","6","8","12"],"optionsEn":["4","6","8","12"],"correct":1},{"id":"mat12","category":"math","difficulty":"medium","ar":"ما ناتج 2 أس 10؟","en":"What is 2 to the power of 10?","optionsAr":["512","1024","2048","100"],"optionsEn":["512","1024","2048","100"],"correct":1},{"id":"mat13","category":"math","difficulty":"medium","ar":"إذا قسمت 100 على نصف، فكم الناتج؟","en":"What is 100 divided by one half?","optionsAr":["50","100","200","25"],"optionsEn":["50","100","200","25"],"correct":2},{"id":"mat14","category":"math","difficulty":"medium","ar":"ما مجموع الأعداد من 1 إلى 10؟","en":"What is the sum of numbers 1 to 10?","optionsAr":["45","55","65","50"],"optionsEn":["45","55","65","50"],"correct":1},{"id":"mat15","category":"math","difficulty":"medium","ar":"كم درجة في الزاوية القائمة؟","en":"How many degrees in a right angle?","optionsAr":["45°","90°","180°","60°"],"optionsEn":["45°","90°","180°","60°"],"correct":1},{"id":"mat16","category":"math","difficulty":"hard","ar":"ما العدد الأولي الذي يلي 97؟","en":"What is the next prime after 97?","optionsAr":["99","101","103","107"],"optionsEn":["99","101","103","107"],"correct":1},{"id":"mat17","category":"math","difficulty":"hard","ar":"إذا كان محيط مربع 36، فكم مساحته؟","en":"A square has perimeter 36. What is its area?","optionsAr":["72","81","108","1296"],"optionsEn":["72","81","108","1296"],"correct":1},{"id":"mat18","category":"math","difficulty":"hard","ar":"ما ناتج 0.1 + 0.2 بدقة رياضية؟","en":"What is 0.1 + 0.2 exactly in math?","optionsAr":["0.3","0.21","0.12","3"],"optionsEn":["0.3","0.21","0.12","3"],"correct":0},{"id":"mat19","category":"math","difficulty":"hard","ar":"كم عدد طرق ترتيب 4 كتب مختلفة على رف؟","en":"In how many ways can 4 different books be arranged?","optionsAr":["12","24","16","8"],"optionsEn":["12","24","16","8"],"correct":1},{"id":"mat20","category":"math","difficulty":"hard","ar":"ما قيمة الجذر التكعيبي للعدد 27؟","en":"What is the cube root of 27?","optionsAr":["3","9","6","27"],"optionsEn":["3","9","6","27"],"correct":0},{"id":"foo01","category":"food","difficulty":"easy","ar":"من أي بلد نشأ السوشي؟","en":"From which country does sushi come?","optionsAr":["الصين","اليابان","كوريا","تايلاند"],"optionsEn":["China","Japan","Korea","Thailand"],"correct":1},{"id":"foo02","category":"food","difficulty":"easy","ar":"ما المكون الرئيسي في الحمص؟","en":"What is the main ingredient in hummus?","optionsAr":["العدس","الحمص","الفول","البازلاء"],"optionsEn":["Lentils","Chickpeas","Fava beans","Peas"],"correct":1},{"id":"foo03","category":"food","difficulty":"easy","ar":"أي فاكهة تلقب بملك الفواكه في جنوب شرق آسيا؟","en":"Which fruit is called the king of fruits in Southeast Asia?","optionsAr":["المانجو","الدوريان","الأناناس","الليتشي"],"optionsEn":["Mango","Durian","Pineapple","Lychee"],"correct":1},{"id":"foo04","category":"food","difficulty":"easy","ar":"ما المشروب المصنوع من حبوب محمصة مطحونة؟","en":"Which drink is made from roasted ground beans?","optionsAr":["الشاي","القهوة","الكاكاو","العصير"],"optionsEn":["Tea","Coffee","Cocoa","Juice"],"correct":1},{"id":"foo05","category":"food","difficulty":"easy","ar":"من أي بلد نشأت البيتزا؟","en":"From which country does pizza come?","optionsAr":["فرنسا","إيطاليا","إسبانيا","اليونان"],"optionsEn":["France","Italy","Spain","Greece"],"correct":1},{"id":"foo06","category":"food","difficulty":"easy","ar":"ما الخضار الأساسي في طبق المسقعة؟","en":"What is the main vegetable in moussaka?","optionsAr":["البطاطس","الباذنجان","الكوسا","الجزر"],"optionsEn":["Potato","Eggplant","Zucchini","Carrot"],"correct":1},{"id":"foo07","category":"food","difficulty":"easy","ar":"أي مكسرات تستخدم في صنع المارزيبان؟","en":"Which nut is used to make marzipan?","optionsAr":["الجوز","اللوز","الفستق","البندق"],"optionsEn":["Walnut","Almond","Pistachio","Hazelnut"],"correct":1},{"id":"foo08","category":"food","difficulty":"medium","ar":"ما أغلى توابل العالم من حيث الوزن؟","en":"What is the world's most expensive spice by weight?","optionsAr":["الفانيليا","الزعفران","الهيل","القرفة"],"optionsEn":["Vanilla","Saffron","Cardamom","Cinnamon"],"correct":1},{"id":"foo09","category":"food","difficulty":"medium","ar":"من أي نبات يستخرج السكر الأبيض عادة غير القصب؟","en":"Besides cane, from which plant is white sugar made?","optionsAr":["الذرة","البنجر","القمح","الأرز"],"optionsEn":["Corn","Sugar beet","Wheat","Rice"],"correct":1},{"id":"foo10","category":"food","difficulty":"medium","ar":"ما الطبق الوطني الشهير في السعودية من الأرز واللحم؟","en":"What is Saudi Arabia's famous rice-and-meat dish?","optionsAr":["المنسف","الكبسة","المندي","الهريس"],"optionsEn":["Mansaf","Kabsa","Mandi","Harees"],"correct":1},{"id":"foo11","category":"food","difficulty":"medium","ar":"أي جبن يستخدم تقليدياً على البيتزا؟","en":"Which cheese is traditionally used on pizza?","optionsAr":["الشيدر","الموزاريلا","البارميزان","الفيتا"],"optionsEn":["Cheddar","Mozzarella","Parmesan","Feta"],"correct":1},{"id":"foo12","category":"food","difficulty":"medium","ar":"ما الفاكهة التي تحتوي بذورها على سطحها الخارجي؟","en":"Which fruit has its seeds on the outside?","optionsAr":["التوت","الفراولة","الكيوي","التين"],"optionsEn":["Blueberry","Strawberry","Kiwi","Fig"],"correct":1},{"id":"foo13","category":"food","difficulty":"medium","ar":"من أي بلد نشأ طبق الكيمتشي؟","en":"From which country does kimchi come?","optionsAr":["اليابان","كوريا","الصين","فيتنام"],"optionsEn":["Japan","Korea","China","Vietnam"],"correct":1},{"id":"foo14","category":"food","difficulty":"medium","ar":"ما المكون الذي يعطي الكاري لونه الأصفر؟","en":"What gives curry its yellow color?","optionsAr":["الزنجبيل","الكركم","الفلفل","الكمون"],"optionsEn":["Ginger","Turmeric","Pepper","Cumin"],"correct":1},{"id":"foo15","category":"food","difficulty":"medium","ar":"أي دولة أكبر منتج للقهوة في العالم؟","en":"Which country is the largest coffee producer?","optionsAr":["كولومبيا","البرازيل","فيتنام","إثيوبيا"],"optionsEn":["Colombia","Brazil","Vietnam","Ethiopia"],"correct":1},{"id":"foo16","category":"food","difficulty":"hard","ar":"ما اسم الفطر الذي يعد من أغلى الأطعمة في العالم؟","en":"Which fungus is among the world's priciest foods?","optionsAr":["الشيتاكي","الكمأة","البورتوبيلو","المحار"],"optionsEn":["Shiitake","Truffle","Portobello","Oyster mushroom"],"correct":1},{"id":"foo17","category":"food","difficulty":"hard","ar":"من أي بلد نشأ طبق الباييلا؟","en":"From which country does paella come?","optionsAr":["البرتغال","إسبانيا","المكسيك","الأرجنتين"],"optionsEn":["Portugal","Spain","Mexico","Argentina"],"correct":1},{"id":"foo18","category":"food","difficulty":"hard","ar":"ما الحبوب الأساسية في طبق الكسكس؟","en":"What grain is couscous made from?","optionsAr":["الأرز","القمح","الشعير","الذرة"],"optionsEn":["Rice","Wheat","Barley","Corn"],"correct":1},{"id":"foo19","category":"food","difficulty":"hard","ar":"أي فيتامين ينتجه الجسم عند التعرض للشمس؟","en":"Which vitamin does the body make from sunlight?","optionsAr":["فيتامين ج","فيتامين د","فيتامين ب12","فيتامين أ"],"optionsEn":["Vitamin C","Vitamin D","Vitamin B12","Vitamin A"],"correct":1},{"id":"foo20","category":"food","difficulty":"hard","ar":"ما أقدم مشروب مخمر معروف في التاريخ؟","en":"What is the oldest known fermented drink?","optionsAr":["النبيذ","البيرة","الميد","الساكي"],"optionsEn":["Wine","Beer","Mead","Sake"],"correct":1},{"id":"cul01","category":"culture","difficulty":"easy","ar":"ما عملة اليابان؟","en":"What is the currency of Japan?","optionsAr":["الوون","اليوان","الين","الروبية"],"optionsEn":["Won","Yuan","Yen","Rupee"],"correct":2},{"id":"cul02","category":"culture","difficulty":"easy","ar":"ما عملة بريطانيا؟","en":"What is the currency of the UK?","optionsAr":["اليورو","الدولار","الجنيه الإسترليني","الفرنك"],"optionsEn":["Euro","Dollar","Pound sterling","Franc"],"correct":2},{"id":"cul03","category":"culture","difficulty":"easy","ar":"ما اللغة الرسمية في البرازيل؟","en":"What is the official language of Brazil?","optionsAr":["الإسبانية","البرتغالية","الفرنسية","الإنجليزية"],"optionsEn":["Spanish","Portuguese","French","English"],"correct":1},{"id":"cul04","category":"culture","difficulty":"easy","ar":"كم عدد قارات العالم؟","en":"How many continents are there?","optionsAr":["5","6","7","8"],"optionsEn":["5","6","7","8"],"correct":2},{"id":"cul05","category":"culture","difficulty":"easy","ar":"ما اللغة الأكثر تحدثاً في العالم من حيث الناطقين الأصليين؟","en":"Which language has the most native speakers?","optionsAr":["الإنجليزية","الماندرين","الإسبانية","الهندية"],"optionsEn":["English","Mandarin","Spanish","Hindi"],"correct":1},{"id":"cul06","category":"culture","difficulty":"easy","ar":"في أي مدينة يقع برج خليفة؟","en":"In which city is Burj Khalifa?","optionsAr":["الرياض","دبي","الدوحة","أبوظبي"],"optionsEn":["Riyadh","Dubai","Doha","Abu Dhabi"],"correct":1},{"id":"cul07","category":"culture","difficulty":"easy","ar":"ما أطول برج في العالم؟","en":"What is the tallest building in the world?","optionsAr":["برج شنغهاي","برج خليفة","برج الميل","برج طوكيو"],"optionsEn":["Shanghai Tower","Burj Khalifa","Mile Tower","Tokyo Skytree"],"correct":1},{"id":"cul08","category":"culture","difficulty":"medium","ar":"كم عدد الدول الأعضاء في الأمم المتحدة تقريباً؟","en":"About how many member states does the UN have?","optionsAr":["150","193","210","120"],"optionsEn":["150","193","210","120"],"correct":1},{"id":"cul09","category":"culture","difficulty":"medium","ar":"ما اللغة الرسمية في إيران؟","en":"What is the official language of Iran?","optionsAr":["العربية","الفارسية","الأردية","التركية"],"optionsEn":["Arabic","Persian","Urdu","Turkish"],"correct":1},{"id":"cul10","category":"culture","difficulty":"medium","ar":"أي دولة لديها أكبر عدد سكان في العالم حالياً؟","en":"Which country currently has the largest population?","optionsAr":["الصين","الهند","أمريكا","إندونيسيا"],"optionsEn":["China","India","USA","Indonesia"],"correct":1},{"id":"cul11","category":"culture","difficulty":"medium","ar":"ما عملة سويسرا؟","en":"What is the currency of Switzerland?","optionsAr":["اليورو","الفرنك السويسري","الكرونة","الجنيه"],"optionsEn":["Euro","Swiss franc","Krona","Pound"],"correct":1},{"id":"cul12","category":"culture","difficulty":"medium","ar":"في أي بلد تقع مدينة البتراء الأثرية؟","en":"In which country is the ancient city of Petra?","optionsAr":["مصر","الأردن","سوريا","العراق"],"optionsEn":["Egypt","Jordan","Syria","Iraq"],"correct":1},{"id":"cul13","category":"culture","difficulty":"medium","ar":"كم عدد حروف الأبجدية العربية؟","en":"How many letters are in the Arabic alphabet?","optionsAr":["26","28","30","32"],"optionsEn":["26","28","30","32"],"correct":1},{"id":"cul14","category":"culture","difficulty":"medium","ar":"ما أقدم مدينة مأهولة باستمرار في العالم غالباً؟","en":"Which city is often cited as the oldest continuously inhabited?","optionsAr":["دمشق","أريحا","بغداد","القاهرة"],"optionsEn":["Damascus","Jericho","Baghdad","Cairo"],"correct":1},{"id":"cul15","category":"culture","difficulty":"medium","ar":"أي لغة تكتب من اليمين إلى اليسار مثل العربية؟","en":"Which language is also written right to left?","optionsAr":["الصينية","العبرية","اليونانية","الروسية"],"optionsEn":["Chinese","Hebrew","Greek","Russian"],"correct":1},{"id":"cul16","category":"culture","difficulty":"hard","ar":"كم عدد لغات الأمم المتحدة الرسمية؟","en":"How many official languages does the UN have?","optionsAr":["4","6","8","10"],"optionsEn":["4","6","8","10"],"correct":1},{"id":"cul17","category":"culture","difficulty":"hard","ar":"ما الدولة الوحيدة التي علمها ليس مستطيلاً؟","en":"Which country's flag is not rectangular?","optionsAr":["بوتان","نيبال","سويسرا","الفاتيكان"],"optionsEn":["Bhutan","Nepal","Switzerland","Vatican City"],"correct":1},{"id":"cul18","category":"culture","difficulty":"hard","ar":"في أي عام افتتح برج خليفة؟","en":"In which year did Burj Khalifa open?","optionsAr":["2008","2010","2012","2015"],"optionsEn":["2008","2010","2012","2015"],"correct":1},{"id":"cul19","category":"culture","difficulty":"hard","ar":"ما أصغر قارة في العالم؟","en":"What is the smallest continent?","optionsAr":["أوروبا","أستراليا","أنتاركتيكا","أمريكا الجنوبية"],"optionsEn":["Europe","Australia","Antarctica","South America"],"correct":1},{"id":"cul20","category":"culture","difficulty":"hard","ar":"كم عدد المناطق الزمنية في روسيا؟","en":"How many time zones does Russia have?","optionsAr":["9","11","13","7"],"optionsEn":["9","11","13","7"],"correct":1}];
// </QUESTION_BANK>
const QUESTION_CATEGORIES = [
  "geography", "science", "history", "sports", "arts",
  "nature", "technology", "math", "food", "culture",
];
const QUESTIONS_WAIT_MS = 20_000;

function qHashSeed(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}
function qRng(seedKey) {
  let a = qHashSeed(seedKey);
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function qShuffle(arr, rand) {
  const out = [...arr];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    const tmp = out[i];
    out[i] = out[j];
    out[j] = tmp;
  }
  return out;
}
function shuffleQuestionOptions(q, seedKey) {
  const order = qShuffle([0, 1, 2, 3], qRng(seedKey));
  return {
    ...q,
    optionsAr: order.map((i) => q.optionsAr[i]),
    optionsEn: order.map((i) => q.optionsEn[i]),
    correct: order.indexOf(q.correct),
  };
}
/** 5 bank questions: 2 easy + 2 medium + 1 hard, distinct categories, unseen first. */
function pickBankQuestions(seed, seenIds = []) {
  let pool = QUESTION_BANK.filter((q) => !seenIds.includes(q.id));
  if (pool.length < 8) {
    const recent = new Set(seenIds.slice(-40));
    pool = QUESTION_BANK.filter((q) => !recent.has(q.id));
  }
  if (pool.length < 5) pool = [...QUESTION_BANK];
  const rand = qRng(`bank-pick:${seed}`);
  const shuffled = qShuffle(pool, rand);
  const picked = [];
  const usedCats = new Set();
  for (const diff of ["easy", "easy", "medium", "medium", "hard"]) {
    const pick =
      shuffled.find((q) => !picked.includes(q) && q.difficulty === diff && !usedCats.has(q.category)) ||
      shuffled.find((q) => !picked.includes(q) && q.difficulty === diff) ||
      shuffled.find((q) => !picked.includes(q) && !usedCats.has(q.category)) ||
      shuffled.find((q) => !picked.includes(q));
    if (pick) {
      picked.push(pick);
      usedCats.add(pick.category);
    }
  }
  return qShuffle(picked, rand).map((q) => shuffleQuestionOptions(q, `bank-opts:${seed}:${q.id}`));
}

function validAiQuestions(qs) {
  if (!Array.isArray(qs) || qs.length !== 5) return false;
  const norm = (s) => String(s || "").trim().toLowerCase().replace(/\s+/g, " ");
  if (new Set(qs.map((q) => norm(q.ar))).size !== 5) return false;
  if (new Set(qs.map((q) => q.category)).size < 4) return false;
  for (const q of qs) {
    if (!QUESTION_CATEGORIES.includes(q.category)) return false;
    if (!["easy", "medium", "hard"].includes(q.difficulty)) return false;
    if (typeof q.ar !== "string" || q.ar.length < 5 || q.ar.length > 220) return false;
    if (typeof q.en !== "string" || q.en.length < 5 || q.en.length > 220) return false;
    if (!/[\u0600-\u06FF]/.test(q.ar) || !/[A-Za-z]/.test(q.en)) return false;
    if (!Array.isArray(q.optionsAr) || q.optionsAr.length !== 4) return false;
    if (!Array.isArray(q.optionsEn) || q.optionsEn.length !== 4) return false;
    if (q.optionsAr.some((o) => typeof o !== "string" || !o.trim() || o.length > 80)) return false;
    if (q.optionsEn.some((o) => typeof o !== "string" || !o.trim() || o.length > 80)) return false;
    if (new Set(q.optionsAr.map(norm)).size !== 4) return false;
    if (new Set(q.optionsEn.map(norm)).size !== 4) return false;
    if (!Number.isInteger(q.correct) || q.correct < 0 || q.correct > 3) return false;
  }
  return true;
}

function buildAiPrompt(seed, avoidTexts) {
  const rand = qRng(`ai-slots:${seed}`);
  const cats = qShuffle(QUESTION_CATEGORIES, rand).slice(0, 5);
  const slots = qShuffle(
    cats.map((category, i) => ({
      category,
      difficulty: ["easy", "easy", "medium", "medium", "hard"][i],
    })),
    rand,
  );
  const avoid = (avoidTexts || []).slice(0, 40);
  return [
    "Generate exactly 5 multiple-choice general-knowledge trivia questions for a fast city-vs-city quiz game played by Arabic and English speakers of all ages.",
    "Slots (in order): " +
      slots.map((s, i) => `${i + 1}. category=${s.category}, difficulty=${s.difficulty}`).join("; ") +
      ".",
    'Reply with ONLY valid JSON, no markdown, in this shape: {"questions":[{"category":"geography","difficulty":"easy","ar":"...","en":"...","optionsAr":["","","",""],"optionsEn":["","","",""],"correct":0}]}',
    "Each question must appear in Modern Standard Arabic (ar) and English (en) with the same meaning, 4 short options in each language in the same order, and correct = index of the one correct option. Vary the correct position across questions.",
    "Rules: only timeless, well-established, unambiguous facts with exactly one defensible answer; plausible but clearly wrong distractors; no politics, no religion, no current events, no opinions, no trick questions; keep numbers identical in both languages using Western digits; options must not repeat within a question.",
    avoid.length ? "Do NOT repeat or rephrase any of these recent questions:\n- " + avoid.join("\n- ") : "",
  ]
    .filter(Boolean)
    .join("\n");
}

/** One fresh AI set via Gemini/OpenAI when a key is configured, else null. */
async function aiGenerateQuestions(seed, avoidTexts, env) {
  const prompt = buildAiPrompt(seed, avoidTexts);
  // One retry when the model returns a malformed/invalid set.
  for (let attempt = 0; attempt < 2; attempt++) {
    const result = await aiGenerateOnce(seed, prompt, env);
    if (result !== "invalid") return result;
  }
  return null;
}

async function aiGenerateOnce(seed, prompt, env) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12_000);
  try {
    let text = null;
    if (env.GEMINI_API_KEY) {
      const model = env.GEMINI_MODEL || "gemini-2.0-flash";
      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json", "x-goog-api-key": env.GEMINI_API_KEY },
          signal: controller.signal,
          body: JSON.stringify({
            contents: [{ parts: [{ text: prompt }] }],
            generationConfig: { responseMimeType: "application/json", temperature: 0.9 },
          }),
        },
      );
      if (!res.ok) return null;
      const body = await res.json();
      text = body?.candidates?.[0]?.content?.parts?.map((p) => p.text || "").join("") || null;
    } else if (env.OPENAI_API_KEY) {
      const res = await fetch("https://api.openai.com/v1/chat/completions", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${env.OPENAI_API_KEY}`,
        },
        signal: controller.signal,
        body: JSON.stringify({
          model: env.OPENAI_MODEL || "gpt-4o-mini",
          temperature: 0.9,
          response_format: { type: "json_object" },
          messages: [
            { role: "system", content: "You are a careful trivia writer for a bilingual Arabic/English quiz game." },
            { role: "user", content: prompt },
          ],
        }),
      });
      if (!res.ok) return null;
      const body = await res.json();
      text = body?.choices?.[0]?.message?.content || null;
    } else {
      return null;
    }
    if (!text) return "invalid";
    let parsed;
    try {
      parsed = JSON.parse(text.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, ""));
    } catch {
      return "invalid";
    }
    const qs = Array.isArray(parsed) ? parsed : parsed.questions;
    if (!validAiQuestions(qs)) return "invalid";
    return qs.map((q) =>
      shuffleQuestionOptions(
        {
          id: `ai-${qHashSeed(q.ar).toString(36)}`,
          category: q.category,
          difficulty: q.difficulty,
          ar: q.ar,
          en: q.en,
          optionsAr: q.optionsAr,
          optionsEn: q.optionsEn,
          correct: q.correct,
        },
        `ai-opts:${seed}:${q.ar}`,
      ),
    );
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

// ---------- storage layer ----------
const REDIS_URL = process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL;
const REDIS_TOKEN = process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN;
const useRedis = Boolean(REDIS_URL && REDIS_TOKEN);
const bootedAt = new Date().toISOString();
if (!useRedis) {
  console.warn(
    "[madinatak-azka] WARNING: no UPSTASH_REDIS_REST_URL/TOKEN — running on " +
      "in-memory storage. Leaderboard cities will be wiped on every " +
      "spin-down/restart/redeploy. Set the two free Upstash env vars " +
      "to make the boards permanent (see README).",
  );
}

async function redis(cmd) {
  // Hard timeout: matchmaking actions are serialized, so one hung storage
  // call would otherwise block every searching player behind it for
  // minutes. Failing fast lets the client's refind loop retry instead.
  const res = await fetch(REDIS_URL, {
    method: "POST",
    headers: { Authorization: `Bearer ${REDIS_TOKEN}`, "Content-Type": "application/json" },
    body: JSON.stringify(cmd),
    signal: AbortSignal.timeout(8_000),
  });
  const body = await res.json();
  if (body.error) throw new Error(body.error);
  return body.result;
}

// In-memory fallback (per warm instance).
const mem = globalThis.__gpMem || (globalThis.__gpMem = new Map());
const memGet = (k) => (mem.has(k) ? mem.get(k) : null);

const store = {
  async get(k) {
    return useRedis ? redis(["GET", k]) : memGet(k);
  },
  async set(k, v) {
    if (useRedis) await redis(["SET", k, v]);
    else mem.set(k, v);
  },
  async del(k) {
    if (useRedis) await redis(["DEL", k]);
    else mem.delete(k);
  },
  async incr(k) {
    if (useRedis) return redis(["INCR", k]);
    const v = Number(memGet(k) || 0) + 1;
    mem.set(k, String(v));
    return v;
  },
  async lpush(k, v) {
    if (useRedis) await redis(["LPUSH", k, v]);
    else mem.set(k, [v, ...(memGet(k) || [])]);
  },
  async lrange(k) {
    return useRedis ? redis(["LRANGE", k, 0, -1]) : memGet(k) || [];
  },
  async ltrim(k, start, stop) {
    if (useRedis) await redis(["LTRIM", k, start, stop]);
    else mem.set(k, (memGet(k) || []).slice(start, stop + 1));
  },
  async lrem(k, v) {
    if (useRedis) await redis(["LREM", k, 0, v]);
    else mem.set(k, (memGet(k) || []).filter((x) => x !== v));
  },
  async hgetall(k) {
    if (useRedis) {
      const flat = await redis(["HGETALL", k]);
      const out = {};
      for (let i = 0; i < flat.length; i += 2) out[flat[i]] = flat[i + 1];
      return out;
    }
    return memGet(k) || {};
  },
  async hset(k, field, v) {
    if (useRedis) await redis(["HSET", k, field, v]);
    else mem.set(k, { ...(memGet(k) || {}), [field]: v });
  },
  async sadd(k, v) {
    if (useRedis) await redis(["SADD", k, v]);
    else {
      const s = new Set(memGet(k) || []);
      s.add(v);
      mem.set(k, [...s]);
    }
  },
  async smembers(k) {
    return useRedis ? redis(["SMEMBERS", k]) : memGet(k) || [];
  },
  async scard(k) {
    return useRedis ? redis(["SCARD", k]) : (memGet(k) || []).length;
  },
  async srem(k, ...members) {
    if (useRedis) await redis(["SREM", k, ...members]);
    else mem.set(k, (memGet(k) || []).filter((x) => !members.includes(x)));
  },
  // One round trip for many keys — matchmaking scans must never pay a
  // sequential GET per historical match (that made search take seconds
  // and grow slower with every match ever played).
  async mget(keys) {
    if (!keys.length) return [];
    if (useRedis) return redis(["MGET", ...keys]);
    return keys.map((k) => memGet(k));
  },
};

// Serialize matchmaking mutations within this process. With the in-memory
// store (Render single instance) this makes queue operations atomic; with
// Redis it still prevents same-instance races, and the merge-on-refind
// logic heals any cross-instance race.
let lockChain = Promise.resolve();
function serialized(fn) {
  const run = lockChain.then(fn, fn);
  lockChain = run.then(
    () => {},
    () => {},
  );
  return run;
}

// ---------- helpers ----------
const now = () => Date.now();
const emptyAnswers = () => [null, null, null, null, null];
function makeCode() {
  const chars = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
  let out = "";
  for (let i = 0; i < 6; i++) out += chars[Math.floor(Math.random() * chars.length)];
  return out;
}
async function loadMatch(id) {
  const raw = await store.get(`gp:match:${id}`);
  return raw ? JSON.parse(raw) : null;
}
// Short-lived scan cache: one findMatch call scans the match list several
// times (cleanup, active room, merge, presence). Match actions are
// serialized in-process, so a 1.5s cache invalidated on every save is safe
// here; any cross-instance staleness heals via the client's refind loop.
let matchesCache = { at: 0, list: null };

async function saveMatch(m, index = false) {
  m.updatedAt = now();
  // Keep the scan cache warm: upsert in place instead of invalidating, so
  // the several scans inside one action don't each reload from storage.
  if (matchesCache.list) {
    const i = matchesCache.list.findIndex((x) => x.id === m.id);
    if (i >= 0) matchesCache.list[i] = m;
    else matchesCache.list.push(m);
  }
  if (!index) {
    // Hot path (polls, answers): one write. The code key and the scan
    // index only change when the match is created.
    await store.set(`gp:match:${m.id}`, JSON.stringify(m));
    return;
  }
  await Promise.all([
    store.set(`gp:match:${m.id}`, JSON.stringify(m)),
    store.set(`gp:code:${m.code}`, String(m.id)),
    store.sadd("gp:matches", String(m.id)),
  ]);
}
async function allMatches() {
  if (matchesCache.list && now() - matchesCache.at < 1_500) {
    return matchesCache.list;
  }
  let out;
  if (!useRedis) {
    out = [];
    for (const [k, v] of mem.entries()) {
      if (k.startsWith("gp:match:")) {
        try {
          out.push(JSON.parse(v));
        } catch {
          /* ignore corrupt entry */
        }
      }
    }
  } else {
    // Two round trips total (SMEMBERS + MGET), however many matches exist.
    const ids = await store.smembers("gp:matches");
    const raws = await store.mget(ids.map((id) => `gp:match:${id}`));
    out = [];
    for (const raw of raws) {
      if (!raw) continue;
      try {
        out.push(JSON.parse(raw));
      } catch {
        /* ignore corrupt entry */
      }
    }
  }
  out.sort((a, b) => a.id - b.id);
  matchesCache = { at: now(), list: out };
  return out;
}

function isFreshWaiting(m, at = now()) {
  if (!m || m.status !== "waiting") return false;
  const freshMs = m.kind === "public" ? PUBLIC_FRESH_MS : CHALLENGE_FRESH_MS;
  return at - m.p1.lastSeen <= freshMs;
}

async function presenceCounts(forMatch) {
  const at = now();
  const online = new Set();
  let searchingCount = 0;
  let queuePosition = 0;
  for (const m of await allMatches()) {
    if (m.status === "waiting" && isFreshWaiting(m, at)) {
      online.add(m.p1.token);
      if (m.kind === "public") {
        searchingCount += 1;
        if (forMatch && m.id <= forMatch.id) queuePosition += 1;
      }
    }
    if (m.status === "playing") {
      if (at - m.p1.lastSeen <= ONLINE_FRESH_MS) online.add(m.p1.token);
      if (m.p2 && at - m.p2.lastSeen <= ONLINE_FRESH_MS) online.add(m.p2.token);
    }
  }
  if (!forMatch || forMatch.status !== "waiting" || forMatch.kind !== "public") {
    queuePosition = 0;
  }
  return { playersOnline: online.size, searchingCount, queuePosition };
}

async function stateFor(m, token) {
  const isP1 = m.p1.token === token;
  const me = isP1 ? m.p1 : m.p2 || { answers: emptyAnswers(), score: 0 };
  const opp = isP1 ? m.p2 : m.p1;
  return {
    matchId: m.id,
    // Invite code only for the room creator, never the opponent/guests.
    code: isP1 ? m.code : null,
    status: m.status,
    kind: m.kind,
    mode: m.mode,
    seed: m.seed,
    startedAt: m.startedAt,
    serverNow: now(),
    opponentCity: opp ? opp.city : null,
    opponentName: opp ? opp.name : null,
    opponentScore: opp ? opp.score : 0,
    opponentAnswers: opp ? opp.answers : emptyAnswers(),
    opponentLastSeen: opp ? opp.lastSeen : 0,
    myScore: me.score,
    myAnswers: me.answers,
    awarded: Boolean(m.awarded),
    questions: m.questions || [],
    questionsSource: m.questionsSource || null,
    // Presence is only shown on the setup/searching screens; skip the
    // scan on the hot live-poll path so scores stay in step.
    ...(m.status === "waiting"
      ? await presenceCounts(m)
      : { playersOnline: 0, searchingCount: 0, queuePosition: 0 }),
  };
}
const emptyState = () => ({
  matchId: null, code: null, status: "none", kind: null, mode: null, seed: null,
  startedAt: null, serverNow: now(), opponentCity: null, opponentName: null,
  opponentScore: 0, opponentAnswers: emptyAnswers(), opponentLastSeen: 0,
  myScore: 0, myAnswers: emptyAnswers(), awarded: false,
  questions: [], questionsSource: null,
  playersOnline: 0, searchingCount: 0, queuePosition: 0,
});

async function awardCity({ city, dateKey, points, correct, won, token }) {
  for (const key of [dateKey, "all"]) {
    const all = await store.hgetall(`gp:stats:${key}`);
    const row = all[city] ? JSON.parse(all[city]) : { points: 0, correct: 0, games: 0, wins: 0 };
    row.points += points;
    row.correct += correct;
    row.games += 1;
    row.wins += won ? 1 : 0;
    await store.hset(`gp:stats:${key}`, city, JSON.stringify(row));
    if (token) await store.sadd(`gp:players:${key}:${city}`, token);
  }
}

async function cityBoard(dateKey, limit) {
  const all = await store.hgetall(`gp:stats:${dateKey}`);
  const rows = [];
  for (const [city, raw] of Object.entries(all)) {
    const r = JSON.parse(raw);
    rows.push({
      city,
      points: r.points,
      correct: r.correct,
      players: await store.scard(`gp:players:${dateKey}:${city}`),
      games: r.games,
      wins: r.wins,
      winRate: r.games > 0 ? Math.round((r.wins / r.games) * 100) : 0,
    });
  }
  rows.sort((a, b) => b.points - a.points || b.correct - a.correct || b.wins - a.wins);
  return rows.slice(0, limit);
}

async function maybeFinalize(m) {
  if (m.status !== "playing" || m.awarded || !m.p2) return m;
  const bothDone =
    m.p1.answers.every((a) => a !== null) && m.p2.answers.every((a) => a !== null);
  const timeUp = m.startedAt && now() > m.startedAt + TOTAL_MS + 5_000;
  if (!bothDone && !timeUp) return m;
  m.status = "done";
  m.awarded = true;
  await saveMatch(m);
  const correct = (p) => p.answers.filter((a) => (a ?? 0) > 0).length;
  await awardCity({
    city: m.p1.city, dateKey: m.dateKey, points: m.p1.score,
    correct: correct(m.p1), won: m.p1.score > m.p2.score,
    token: m.p1.statsToken || m.p1.token,
  });
  await awardCity({
    city: m.p2.city, dateKey: m.dateKey, points: m.p2.score,
    correct: correct(m.p2), won: m.p2.score > m.p1.score,
    token: m.p2.statsToken || m.p2.token,
  });
  return m;
}

async function createMatch(args, kind) {
  const id = await store.incr("gp:seq");
  const m = {
    id,
    code: makeCode(),
    status: "waiting",
    kind,
    mode: args.mode || "free",
    seed: args.mode === "daily" ? `smart:${args.dateKey}` : `smart-free:${now()}:${Math.random()}`,
    dateKey: args.dateKey,
    createdAt: now(),
    startedAt: null,
    awarded: false,
    questions: null,
    questionsSource: null,
    p1Seen: Array.isArray(args.seenIds) ? args.seenIds.slice(0, 250) : [],
    p1: {
      token: args.token, statsToken: args.statsToken || null,
      city: args.city, name: args.name || null,
      answers: emptyAnswers(), score: 0, lastSeen: now(),
    },
    p2: null,
  };
  await Promise.all([
    saveMatch(m, true),
    kind === "public" ? store.lpush("gp:queue", String(id)) : Promise.resolve(),
    store.set(`gp:player:${args.token}`, String(id)),
  ]);
  return m;
}

async function joinMatch(m, args) {
  // Bank set picked for the creator may repeat questions the joiner has
  // seen: re-pick avoiding both (free mode only; daily set is shared).
  if (m.mode === "free" && m.questionsSource === "bank" && m.questions) {
    const joinerSeen = new Set(args.seenIds || []);
    if (m.questions.some((q) => joinerSeen.has(q.id))) {
      m.questions = pickBankQuestions(`match:${m.id}:${m.seed}:join`, [
        ...(m.p1Seen || []),
        ...(args.seenIds || []),
      ]);
    }
  }
  m.p2 = {
    token: args.token, statsToken: args.statsToken || null,
    city: args.city, name: args.name || null,
    answers: emptyAnswers(), score: 0, lastSeen: now(),
  };
  m.status = "playing";
  // No set attached yet: stretch the VS countdown while questions
  // generate; attaching pulls the start back to attach-time + 2.5s.
  m.startedAt = now() + (m.questions ? COUNTDOWN_MS : QUESTIONS_WAIT_MS);
  await Promise.all([
    saveMatch(m),
    store.lrem("gp:queue", String(m.id)),
    store.set(`gp:player:${args.token}`, String(m.id)),
  ]);
  return m;
}

async function cancelWaiting(m) {
  if (m.status !== "waiting") return;
  m.status = "cancelled";
  await Promise.all([saveMatch(m), store.lrem("gp:queue", String(m.id))]);
}

/**
 * Expire waiting rooms whose owner stopped polling (closed tab, lost
 * net), settle matches both players abandoned after playing (so earned
 * city points are not lost), and prune the scan index so matchmaking
 * scans stay bounded however many matches have ever been played. Match
 * records themselves are kept; only the index entry goes.
 */
let lastCleanupAt = 0;
async function cleanupMatches() {
  const at = now();
  // Throttle: cleanup is housekeeping (expiry/pruning), and freshness is
  // re-checked at pairing time, so running it on every search/poll only
  // adds storage round trips in front of waiting players.
  if (at - lastCleanupAt < 8_000) return;
  lastCleanupAt = at;
  const matches = await allMatches();
  const byId = new Map(matches.map((m) => [String(m.id), m]));
  const pruneIds = [];
  for (const m of matches) {
    if (m.status === "waiting" && !isFreshWaiting(m, at)) {
      await cancelWaiting(m);
    } else if (
      m.status === "playing" &&
      m.startedAt &&
      at > m.startedAt + TOTAL_MS + 10 * 60_000
    ) {
      const played =
        m.p1.answers.some((a) => a !== null) ||
        (m.p2 && m.p2.answers.some((a) => a !== null));
      if (played) await maybeFinalize(m);
      else {
        m.status = "cancelled";
        await saveMatch(m);
      }
    }
    if (
      (m.status === "done" || m.status === "cancelled") &&
      at - (m.updatedAt || m.createdAt || 0) > 10 * 60_000
    ) {
      pruneIds.push(String(m.id));
    }
  }
  if (pruneIds.length) {
    // One multi-member SREM: the first cleanup after a deploy may prune
    // a long history, and the searching player must not pay per match.
    await store.srem("gp:matches", ...pruneIds);
    if (matchesCache.list) {
      const gone = new Set(pruneIds);
      matchesCache.list = matchesCache.list.filter((m) => !gone.has(String(m.id)));
    }
  }
  // Prune queue ids that no longer point at a fresh public waiter.
  const queue = await store.lrange("gp:queue");
  const staleQueue = queue.filter((id) => {
    const m = byId.get(String(id));
    return !m || m.status !== "waiting" || m.kind !== "public";
  });
  if (staleQueue.length) {
    await Promise.all(staleQueue.map((id) => store.lrem("gp:queue", String(id))));
  }
}

async function activeMatchFor(token) {
  const id = await store.get(`gp:player:${token}`);
  let m = id ? await loadMatch(id) : null;
  if (!m || (m.status !== "waiting" && m.status !== "playing")) {
    // Fall back to a scan: the player pointer may be stale (older deploys,
    // merged rooms) while a waiting/playing room for this token exists.
    const mine = (await allMatches()).filter(
      (x) =>
        (x.p1.token === token || (x.p2 && x.p2.token === token)) &&
        (x.status === "waiting" || x.status === "playing"),
    );
    m = mine.find((x) => x.status === "playing") || mine[mine.length - 1] || null;
    if (m) await store.set(`gp:player:${token}`, String(m.id));
  }
  if (!m) return null;
  if (m.status === "waiting" && !isFreshWaiting(m)) {
    await cancelWaiting(m);
    return null;
  }
  if (m.status === "playing" && m.startedAt && now() > m.startedAt + TOTAL_MS + 30_000) {
    await maybeFinalize(m);
    return null;
  }
  return m;
}

/** Drop duplicate waiting rooms for one player (past races / stale intents). */
async function cancelOwnWaitingExcept(token, exceptId) {
  for (const m of await allMatches()) {
    if (m.status === "waiting" && m.p1.token === token && m.id !== exceptId) {
      await cancelWaiting(m);
    }
  }
}

/**
 * Re-purpose the player's waiting room for the newly chosen intent
 * (public queue <-> private challenge), refreshing identity fields and the
 * freshness heartbeat, keeping the invite code.
 */
async function refreshWaiting(m, args, kind) {
  const intentChanged =
    (args.mode && m.mode !== args.mode) || (args.dateKey && m.dateKey !== args.dateKey);
  if (intentChanged) {
    m.questions = null;
    m.questionsSource = null;
  }
  if (Array.isArray(args.seenIds)) m.p1Seen = args.seenIds.slice(0, 250);
  m.kind = kind;
  m.mode = args.mode || m.mode;
  m.seed =
    m.mode === "daily"
      ? `smart:${args.dateKey}`
      : args.mode === "free" && m.seed.startsWith("smart:")
        ? `smart-free:${now()}:${Math.random()}`
        : m.seed;
  m.dateKey = args.dateKey || m.dateKey;
  m.p1.statsToken = args.statsToken || m.p1.statsToken;
  m.p1.city = args.city;
  m.p1.name = args.name || null;
  m.p1.lastSeen = now();
  await store.lrem("gp:queue", String(m.id));
  await Promise.all([
    saveMatch(m),
    kind === "public" ? store.lpush("gp:queue", String(m.id)) : Promise.resolve(),
    store.set(`gp:player:${args.token}`, String(m.id)),
  ]);
  return m;
}

/** Join the oldest fresh public waiter, whatever their city. */
async function joinWaitingOpponent(args) {
  const at = now();
  const waiting = (await allMatches()).filter(
    (m) =>
      m.status === "waiting" &&
      m.kind === "public" &&
      m.p1.token !== args.token &&
      isFreshWaiting(m, at),
  );
  const pick = waiting[0];
  if (!pick) return null;
  return joinMatch(pick, args);
}


// ---------- question sets (daily cache + recent avoid-list) ----------
async function recentAvoidTexts() {
  const raw = await store.lrange("gp:recentq");
  const texts = [];
  for (const entry of raw.slice(0, 12)) {
    try {
      for (const q of JSON.parse(entry)) texts.push(q.ar);
    } catch {
      /* ignore corrupt entry */
    }
  }
  return texts;
}
async function storeRecentSet(questions) {
  await store.lpush("gp:recentq", JSON.stringify(questions));
  await store.ltrim("gp:recentq", 0, 29);
}
/** Fresh per-match set: AI when a key is configured, else rotating bank. */
async function freshQuestionSet(seed, seenIds) {
  const ai = await aiGenerateQuestions(seed, await recentAvoidTexts(), process.env);
  if (ai) {
    await storeRecentSet(ai);
    return { questions: ai, source: "ai" };
  }
  const bank = pickBankQuestions(seed, seenIds || []);
  await storeRecentSet(bank);
  return { questions: bank, source: "bank" };
}
/** Shared daily set: generated once per day, reused by all daily play. */
async function dailyQuestionSet(dateKey) {
  const load = async () => {
    const raw = await store.get(`gp:dailyq:${dateKey}`);
    if (!raw) return null;
    try {
      const set = JSON.parse(raw);
      return set.questions?.length === 5 ? set : null;
    } catch {
      return null;
    }
  };
  const existing = await load();
  if (existing) return existing;
  const ai = await aiGenerateQuestions(`daily:${dateKey}`, await recentAvoidTexts(), process.env);
  const set = ai
    ? { questions: ai, source: "ai" }
    : { questions: pickBankQuestions(`daily:${dateKey}`, []), source: "bank" };
  const raced = await load();
  if (raced) return raced;
  await store.set(`gp:dailyq:${dateKey}`, JSON.stringify(set));
  await storeRecentSet(set.questions);
  return set;
}

// ---------- actions ----------
const actions = {
  async findMatch(args) {
    await cleanupMatches();
    const mine = await activeMatchFor(args.token);
    if (mine && mine.status === "playing") {
      const me = mine.p1.token === args.token ? mine.p1 : mine.p2;
      if (me) {
        me.lastSeen = now();
        await saveMatch(mine);
      }
      return stateFor(mine, args.token);
    }
    if (mine && mine.status === "waiting") {
      // Never just hand the waiting room back (that is how two searchers
      // stayed invisible to each other): refresh it into the public queue,
      // then merge with any other waiting player.
      const refreshed = await refreshWaiting(mine, args, "public");
      await cancelOwnWaitingExcept(args.token, refreshed.id);
      const joined = await joinWaitingOpponent(args);
      if (joined) {
        await cancelWaiting(refreshed);
        return stateFor(joined, args.token);
      }
      return stateFor(refreshed, args.token);
    }
    const joined = await joinWaitingOpponent(args);
    if (joined) return stateFor(joined, args.token);
    return stateFor(await createMatch(args, "public"), args.token);
  },

  async createChallenge(args) {
    await cleanupMatches();
    const mine = await activeMatchFor(args.token);
    if (mine && mine.status === "playing") return stateFor(mine, args.token);
    if (mine && mine.status === "waiting") {
      const refreshed = await refreshWaiting(mine, args, "challenge");
      await cancelOwnWaitingExcept(args.token, refreshed.id);
      return stateFor(refreshed, args.token);
    }
    return stateFor(await createMatch(args, "challenge"), args.token);
  },

  async joinChallenge(args) {
    await cleanupMatches();
    const id = await store.get(`gp:code:${String(args.code).toUpperCase()}`);
    const m = id ? await loadMatch(id) : null;
    if (!m || m.status === "cancelled" || m.status === "done") {
      return { ...emptyState(), error: "not_found" };
    }
    if (m.p1.token === args.token || (m.p2 && m.p2.token === args.token)) {
      return { ...(await stateFor(m, args.token)), error: "own" };
    }
    if (m.status !== "waiting" || m.p2) return { ...emptyState(), error: "full" };
    const mine = await activeMatchFor(args.token);
    if (mine && mine.status === "playing") return { ...emptyState(), error: "full" };
    const joined = await joinMatch(m, args);
    // Leave no ghost queue entry behind for the joiner.
    if (mine && mine.status === "waiting") await cancelWaiting(mine);
    await cancelOwnWaitingExcept(args.token, joined.id);
    return { ...(await stateFor(joined, args.token)), error: null };
  },

  async matchmakingStatus() {
    await cleanupMatches();
    const presence = await presenceCounts(null);
    return {
      playersOnline: presence.playersOnline,
      searchingCount: presence.searchingCount,
      serverNow: now(),
    };
  },

  async matchState(args) {
    let m = await loadMatch(args.matchId);
    if (!m) return emptyState();
    const me = m.p1.token === args.token ? m.p1 : m.p2 && m.p2.token === args.token ? m.p2 : null;
    // Only the two participants may read a match (ids are sequential).
    if (!me) return emptyState();
    // Heartbeat at most every 5s (freshness window is 45s): polls run
    // every 900ms per player under the matchmaking lock, and a storage
    // write per poll queues searching players behind live ones.
    if (m.status !== "done" && m.status !== "cancelled" && now() - me.lastSeen > 5_000) {
      me.lastSeen = now();
      await saveMatch(m);
    }
    m = await maybeFinalize(m);
    return stateFor(m, args.token);
  },

  async submitAnswer(args) {
    let m = await loadMatch(args.matchId);
    if (!m) return emptyState();
    const me = m.p1.token === args.token ? m.p1 : m.p2 && m.p2.token === args.token ? m.p2 : null;
    if (!me) return emptyState();
    if (m.status === "playing" && m.startedAt) {
      const roundStart = m.startedAt + args.qIndex * ROUND_MS;
      const answerEnd = roundStart + ANSWER_MS;
      const inWindow = now() >= roundStart - 1500 && now() <= answerEnd + 2000;
      const lateZero = args.points === 0 && now() <= roundStart + ROUND_MS + 2000;
      if ((inWindow || lateZero) && me.answers[args.qIndex] === null) {
        const remaining = Math.max(0, (answerEnd - now()) / 1000);
        const cap = now() > answerEnd ? 0 : 100 + Math.ceil(remaining) * 5 + 5;
        me.answers[args.qIndex] = Math.min(args.points, cap);
        me.score = me.answers.reduce((s, a) => s + (a ?? 0), 0);
        me.lastSeen = now();
        await saveMatch(m);
      }
    }
    m = await maybeFinalize(m);
    return stateFor(m, args.token);
  },

  async cancelMatch(args) {
    const m = await loadMatch(args.matchId);
    if (m && m.status === "waiting" && m.p1.token === args.token) {
      await cancelWaiting(m);
      return { ok: true };
    }
    return { ok: false };
  },


  async generateQuestionSet(args) {
    if (args.matchId) {
      const match = await loadMatch(args.matchId);
      if (!match || (match.p1.token !== args.token && !(match.p2 && match.p2.token === args.token))) {
        return { questions: [], source: "bank", state: null };
      }
      if (match.questions) {
        return {
          questions: match.questions,
          source: match.questionsSource || "bank",
          state: await stateFor(match, args.token),
        };
      }
      const seen = [...(match.p1Seen || []), ...(args.seenIds || [])];
      const set =
        match.mode === "daily"
          ? await dailyQuestionSet(match.dateKey || args.dateKey)
          : await freshQuestionSet(`match:${match.id}:${match.seed}`, seen);
      // Attach under the matchmaking lock, only before the round clock
      // starts; attaching during the countdown pulls the start to +2.5s.
      const state = await serialized(async () => {
        const fresh = await loadMatch(args.matchId);
        if (!fresh) return null;
        if (
          !fresh.questions &&
          (fresh.status === "waiting" ||
            (fresh.status === "playing" && fresh.startedAt && now() < fresh.startedAt))
        ) {
          fresh.questions = set.questions;
          fresh.questionsSource = set.source;
          if (fresh.status === "playing") fresh.startedAt = now() + 2_500;
          await saveMatch(fresh);
        }
        return stateFor(fresh, args.token);
      });
      return {
        questions: state?.questions?.length ? state.questions : set.questions,
        source: state?.questionsSource || set.source,
        state,
      };
    }
    if (args.mode === "daily") {
      const set = await dailyQuestionSet(args.dateKey);
      return { questions: set.questions, source: set.source, state: null };
    }
    // Training generation is rate-limited per player.
    const last = Number((await store.get(`gp:genrate:${args.token}`)) || 0);
    if (now() - last < 15_000) {
      return {
        questions: pickBankQuestions(`training:${args.token}:${now()}`, args.seenIds || []),
        source: "bank",
        state: null,
      };
    }
    await store.set(`gp:genrate:${args.token}`, String(now()));
    const set = await freshQuestionSet(`training:${args.token}:${now()}`, args.seenIds || []);
    return { questions: set.questions, source: set.source, state: null };
  },

  async submitCityBattle(args) {
    const dateKey = args.dateKey || new Date().toISOString().slice(0, 10);
    await awardCity({
      city: args.city, dateKey, points: args.points,
      correct: args.correct || 0, won: Boolean(args.won), token: args.token,
    });
    return { rows: await cityBoard(dateKey, 20) };
  },

  async cityLeaderboard(args) {
    const key = args.scope === "all" ? "all" : args.dateKey || new Date().toISOString().slice(0, 10);
    return { rows: await cityBoard(key, args.limit || 20) };
  },

  async submitScore(args) {
    const id = await store.incr("gp:score-seq");
    const row = {
      id, city: args.city, name: args.name || null, score: args.score,
      mode: args.mode, dateKey: args.dateKey, dabs: args.dabs,
      created_at: new Date().toISOString(),
    };
    await store.lpush(`gp:scores:${args.dateKey}`, JSON.stringify(row));
    return { id };
  },

  async leaderboard(args) {
    const raw = await store.lrange(`gp:scores:${args.dateKey}`);
    const all = raw.map((r) => JSON.parse(r)).filter((r) => r.mode === "daily");
    const rows = all
      .filter((r) => !args.city || r.city === args.city)
      .sort((a, b) => b.score - a.score || a.dabs - b.dabs || a.id - b.id)
      .slice(0, args.limit || 20)
      .map(({ mode, dateKey, ...rest }) => rest);
    return { rows, totalToday: all.length };
  },

  async submitRareAnswers(args) {
    const counts = [];
    for (const a of args.answers) {
      const field = `${a.promptId}|${a.answerNorm}`;
      const all = await store.hgetall("gp:rare");
      const count = Number(all[field] || 0) + 1;
      await store.hset("gp:rare", field, String(count));
      counts.push({ promptId: a.promptId, count });
    }
    return { counts };
  },
};

// Actions that mutate matchmaking state run under the in-process lock.
const SERIALIZED = new Set([
  "findMatch",
  "createChallenge",
  "joinChallenge",
  "matchState",
  "submitAnswer",
  "cancelMatch",
  "submitCityBattle",
]);

// ---------- CORS (GitHub Pages -> Render is cross-origin) ----------
const DEFAULT_ORIGINS = "https://omardhaif3.github.io";
function applyCors(req, res) {
  const origin = req.headers && (req.headers.origin || req.headers.Origin);
  const allowed = (process.env.ALLOWED_ORIGINS || DEFAULT_ORIGINS)
    .split(",")
    .map((o) => o.trim())
    .filter(Boolean);
  const isLocal =
    origin &&
    (origin.startsWith("http://localhost:") || origin.startsWith("http://127.0.0.1:"));
  if (origin && (allowed.includes("*") || allowed.includes(origin) || isLocal)) {
    if (typeof res.setHeader === "function") {
      res.setHeader("Access-Control-Allow-Origin", origin);
      res.setHeader("Access-Control-Allow-Methods", "POST, GET, OPTIONS");
      res.setHeader("Access-Control-Allow-Headers", "Content-Type");
      res.setHeader("Access-Control-Max-Age", "86400");
      res.setHeader("Vary", "Origin");
    }
    return true;
  }
  return false;
}

export default async function handler(req, res) {
  applyCors(req, res);
  if (req.method === "OPTIONS") {
    if (typeof res.status === "function") res.status(204);
    if (typeof res.end === "function") res.end();
    else res.json({});
    return;
  }
  if (req.method === "GET") {
    res.status(200).json({
      ok: true,
      service: "madinatak-azka-api",
      // "durable-redis" = leaderboard survives restarts forever;
      // "memory-ephemeral" = cities vanish on spin-down/redeploy.
      storage: useRedis ? "durable-redis" : "memory-ephemeral",
      bootedAt,
      actions: Object.keys(actions),
    });
    return;
  }
  if (req.method !== "POST") {
    res.status(405).json({ error: "method_not_allowed" });
    return;
  }
  try {
    const { action, args } = req.body || {};
    const fn = actions[action];
    if (!fn) {
      res.status(404).json({ error: `unknown action: ${action}` });
      return;
    }
    const data = SERIALIZED.has(action)
      ? await serialized(() => fn(args || {}))
      : await fn(args || {});
    res.status(200).json({ data });
  } catch (e) {
    res.status(500).json({ error: String(e && e.message ? e.message : e) });
  }
}

// Test hooks (unused in production): direct action access + clean state.
export const __actions = actions;
export function __resetForTests() {
  mem.clear();
}
