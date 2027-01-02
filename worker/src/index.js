// «مدينتك أذكى؟» — Cloudflare Worker backend (free tier)
//
// خادم المباريات الحقيقية ولوحات الصدارة لموقع GitHub Pages الثابت.
// Implements the same action protocol the web client uses:
//   POST /actions  { "action": "findMatch", "args": { ... } }  ->  { "data": ... }
//   GET  /health   ->  { "ok": true, ... }
//
// Storage: ONE Durable Object ("main") holds all state in its persistent
// storage. A single DO instance serializes every request, which makes the
// matchmaking queue atomic (two players can never grab the same opponent)
// and keeps leaderboards consistent — no KV eventual-consistency races.
// SQLite-backed Durable Objects are included in the Workers Free plan.
//
// CORS: browser calls are accepted from ALLOWED_ORIGINS (comma-separated
// env var, defaults to the GitHub Pages origin below).

const ANSWER_MS = 10_000;
const ROUND_MS = 13_500;
const TOTAL_MS = ROUND_MS * 5;
// VS countdown after pairing. 5s (not 3.5s) so the waiting player — who
// learns about the match on their next poll — never loses Q1 time to
// network/storage latency.
const COUNTDOWN_MS = 5_000;
// A waiting room is matchable only while its owner keeps polling
// (lastSeen freshness): closed tabs expire, active searchers never do.
const PUBLIC_FRESH_MS = 45_000;
const CHALLENGE_FRESH_MS = 3 * 60_000;
const ONLINE_FRESH_MS = 45_000;
const DEFAULT_ORIGINS = "https://omardhaif3.github.io";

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

// ---------- validation (mirrors server/src/actions.ts zod schemas) ----------
const isStr = (v, min, max) => typeof v === "string" && v.trim().length >= min && v.trim().length <= max;
const isInt = (v, min, max) => Number.isInteger(v) && v >= min && v <= max;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

const validSeen = (a) =>
  a.seenIds === undefined ||
  (Array.isArray(a.seenIds) && a.seenIds.length <= 250 && a.seenIds.every((x) => isStr(x, 1, 40)));

function validJoin(a) {
  return (
    a &&
    validSeen(a) &&
    isStr(a.token, 8, 80) &&
    (a.statsToken === undefined || isStr(a.statsToken, 8, 80)) &&
    isStr(a.city, 1, 60) &&
    (a.name === undefined || isStr(a.name, 0, 24)) &&
    (a.mode === undefined || a.mode === "daily" || a.mode === "free") &&
    typeof a.dateKey === "string" &&
    DATE_RE.test(a.dateKey)
  );
}

const VALIDATORS = {
  findMatch: validJoin,
  createChallenge: validJoin,
  joinChallenge: (a) => validJoin(a) && isStr(a.code, 4, 12),
  matchState: (a) => a && isInt(a.matchId, 1, Number.MAX_SAFE_INTEGER) && isStr(a.token, 8, 80),
  submitAnswer: (a) =>
    a &&
    isInt(a.matchId, 1, Number.MAX_SAFE_INTEGER) &&
    isStr(a.token, 8, 80) &&
    isInt(a.qIndex, 0, 4) &&
    isInt(a.points, 0, 150),
  cancelMatch: (a) => a && isInt(a.matchId, 1, Number.MAX_SAFE_INTEGER) && isStr(a.token, 8, 80),
  matchmakingStatus: (a) => !a || typeof a === "object",
  generateQuestionSet: (a) =>
    a &&
    validSeen(a) &&
    isStr(a.token, 8, 80) &&
    (a.mode === undefined || a.mode === "daily" || a.mode === "free") &&
    typeof a.dateKey === "string" &&
    DATE_RE.test(a.dateKey) &&
    (a.matchId === undefined || isInt(a.matchId, 1, Number.MAX_SAFE_INTEGER)) &&
    (a.allowBank === undefined || typeof a.allowBank === "boolean") &&
    (a.aiQuestions === undefined || validAiQuestions(a.aiQuestions)),
  submitCityBattle: (a) =>
    a &&
    isStr(a.city, 1, 60) &&
    isInt(a.points, 0, 1000) &&
    typeof a.won === "boolean" &&
    (a.correct === undefined || isInt(a.correct, 0, 5)) &&
    (a.token === undefined || isStr(a.token, 8, 80)) &&
    (a.dateKey === undefined || DATE_RE.test(a.dateKey)),
  cityLeaderboard: (a) =>
    !a ||
    ((a.scope === undefined || a.scope === "daily" || a.scope === "all") &&
      (a.dateKey === undefined || DATE_RE.test(a.dateKey)) &&
      (a.limit === undefined || isInt(a.limit, 1, 50))),
  submitScore: (a) =>
    a &&
    isStr(a.city, 1, 60) &&
    (a.name === undefined || isStr(a.name, 0, 40)) &&
    isInt(a.score, 0, 100) &&
    (a.mode === "daily" || a.mode === "free") &&
    DATE_RE.test(a.dateKey || "") &&
    isInt(a.dabs, 1, 10),
  leaderboard: (a) =>
    a &&
    DATE_RE.test(a.dateKey || "") &&
    (a.city === undefined || isStr(a.city, 0, 60)) &&
    (a.limit === undefined || isInt(a.limit, 1, 50)),
  submitRareAnswers: (a) =>
    a &&
    Array.isArray(a.answers) &&
    a.answers.length >= 1 &&
    a.answers.length <= 7 &&
    a.answers.every(
      (x) => x && isStr(x.promptId, 1, 40) && isStr(x.answerNorm, 1, 80) && isStr(x.answerText, 1, 80),
    ),
};

// ---------- state ----------
function freshState() {
  return {
    seq: 0,
    scoreSeq: 0,
    matches: {}, // id -> match
    codes: {}, // invite code -> match id
    queue: [], // waiting public match ids, oldest first
    players: {}, // player token -> active match id
    stats: {}, // dateKey|'all' -> city -> {points, correct, games, wins}
    cityPlayers: {}, // `${dateKey}|${city}` -> [tokens]
    scores: {}, // dateKey -> [color-game rows]
    rare: {}, // `${promptId}|${answerNorm}` -> count
    dailyQuestions: {}, // dateKey -> {questions, source} shared daily set
    recentSets: [], // last generated sets, for AI do-not-repeat lists
    genRate: {}, // token -> last training generation time
  };
}

const now = () => Date.now();
const emptyAnswers = () => [null, null, null, null, null];
const utcDateKey = () => new Date().toISOString().slice(0, 10);

function makeCode() {
  const chars = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
  let out = "";
  for (let i = 0; i < 6; i++) out += chars[Math.floor(Math.random() * chars.length)];
  return out;
}

/** Bound stored state: drop finished matches and old daily buckets. */
function prune(s) {
  const cutoff = now() - 2 * 60 * 60_000;
  for (const [id, m] of Object.entries(s.matches)) {
    const staleWaiting = m.status === "waiting" && !isFreshWaiting(m);
    const staleDone = (m.status === "done" || m.status === "cancelled") && m.createdAt < cutoff;
    if (staleWaiting || staleDone) {
      if (staleWaiting) m.status = "cancelled";
      if (staleDone) {
        delete s.matches[id];
        delete s.codes[m.code];
      }
    }
  }
  s.queue = s.queue.filter((id) => s.matches[id] && s.matches[id].status === "waiting");
  const dayMs = 24 * 60 * 60_000;
  const scoreCutoff = new Date(now() - 7 * dayMs).toISOString().slice(0, 10);
  for (const key of Object.keys(s.scores)) if (key < scoreCutoff) delete s.scores[key];
  const statsCutoff = new Date(now() - 31 * dayMs).toISOString().slice(0, 10);
  for (const key of Object.keys(s.stats)) {
    if (key !== "all" && key < statsCutoff) delete s.stats[key];
  }
  for (const key of Object.keys(s.dailyQuestions || {})) {
    if (key < scoreCutoff) delete s.dailyQuestions[key];
  }
  s.recentSets = (s.recentSets || []).slice(0, 12);
  for (const [token, at] of Object.entries(s.genRate || {})) {
    if (now() - at > 60_000) delete s.genRate[token];
  }
  for (const key of Object.keys(s.cityPlayers)) {
    const dateKey = key.split("|")[0];
    if (dateKey !== "all" && dateKey < statsCutoff) delete s.cityPlayers[key];
  }
}

// ---------- game logic (same semantics as server/src/actions.ts) ----------
function isFreshWaiting(m) {
  if (!m || m.status !== "waiting") return false;
  const freshMs = m.kind === "public" ? PUBLIC_FRESH_MS : CHALLENGE_FRESH_MS;
  return now() - m.p1.lastSeen <= freshMs;
}

function presenceCounts(s, forMatch) {
  const at = now();
  const online = new Set();
  let searchingCount = 0;
  let queuePosition = 0;
  const matches = Object.values(s.matches).sort((a, b) => a.id - b.id);
  for (const m of matches) {
    if (m.status === "waiting" && isFreshWaiting(m)) {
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
  if (!forMatch || forMatch.status !== "waiting" || forMatch.kind !== "public") queuePosition = 0;
  return { playersOnline: online.size, searchingCount, queuePosition };
}

function stateFor(s, m, token) {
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
    ...presenceCounts(s, m),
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

function awardCity(s, { city, dateKey, points, correct, won, token }) {
  for (const key of [dateKey, "all"]) {
    const bucket = s.stats[key] || (s.stats[key] = {});
    const row = bucket[city] || (bucket[city] = { points: 0, correct: 0, games: 0, wins: 0 });
    row.points += points;
    row.correct += correct;
    row.games += 1;
    row.wins += won ? 1 : 0;
    if (token) {
      const list = s.cityPlayers[`${key}|${city}`] || (s.cityPlayers[`${key}|${city}`] = []);
      if (!list.includes(token)) list.push(token);
    }
  }
}

function cityBoard(s, dateKey, limit) {
  const bucket = s.stats[dateKey] || {};
  const rows = Object.entries(bucket).map(([city, r]) => ({
    city,
    points: r.points,
    correct: r.correct,
    players: (s.cityPlayers[`${dateKey}|${city}`] || []).length,
    games: r.games,
    wins: r.wins,
    winRate: r.games > 0 ? Math.round((r.wins / r.games) * 100) : 0,
  }));
  rows.sort((a, b) => b.points - a.points || b.correct - a.correct || b.wins - a.wins);
  return rows.slice(0, limit);
}

function maybeFinalize(s, m) {
  if (m.status !== "playing" || m.awarded || !m.p2) return m;
  const bothDone =
    m.p1.answers.every((a) => a !== null) && m.p2.answers.every((a) => a !== null);
  const timeUp = m.startedAt && now() > m.startedAt + TOTAL_MS + 5_000;
  if (!bothDone && !timeUp) return m;
  m.status = "done";
  m.awarded = true;
  const correct = (p) => p.answers.filter((a) => (a ?? 0) > 0).length;
  awardCity(s, {
    city: m.p1.city, dateKey: m.dateKey, points: m.p1.score,
    correct: correct(m.p1), won: m.p1.score > m.p2.score, token: m.p1.statsToken || m.p1.token,
  });
  awardCity(s, {
    city: m.p2.city, dateKey: m.dateKey, points: m.p2.score,
    correct: correct(m.p2), won: m.p2.score > m.p1.score, token: m.p2.statsToken || m.p2.token,
  });
  return m;
}

function createMatch(s, args, kind) {
  const id = ++s.seq;
  let code = makeCode();
  while (s.codes[code]) code = makeCode();
  const m = {
    id,
    code,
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
      city: args.city.trim(), name: args.name?.trim() || null,
      answers: emptyAnswers(), score: 0, lastSeen: now(),
    },
    p2: null,
  };
  s.matches[id] = m;
  s.codes[code] = id;
  if (kind === "public") s.queue.push(id);
  s.players[args.token] = id;
  return m;
}

function joinMatch(s, m, args) {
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
    city: args.city.trim(), name: args.name?.trim() || null,
    answers: emptyAnswers(), score: 0, lastSeen: now(),
  };
  m.status = "playing";
  m.startedAt = now() + (m.questions ? COUNTDOWN_MS : QUESTIONS_WAIT_MS);
  s.queue = s.queue.filter((id) => id !== m.id);
  s.players[args.token] = m.id;
  return m;
}

function cancelWaiting(s, m) {
  if (m.status !== "waiting") return;
  m.status = "cancelled";
  s.queue = s.queue.filter((q) => q !== m.id);
}

function cleanupMatches(s) {
  for (const m of Object.values(s.matches)) {
    if (m.status === "waiting" && !isFreshWaiting(m)) cancelWaiting(s, m);
    // Settle matches both players abandoned after playing so earned city
    // points still reach the leaderboard.
    if (
      m.status === "playing" &&
      m.startedAt &&
      now() > m.startedAt + TOTAL_MS + 10 * 60_000
    ) {
      const played =
        m.p1.answers.some((a) => a !== null) ||
        (m.p2 && m.p2.answers.some((a) => a !== null));
      if (played) maybeFinalize(s, m);
      else m.status = "cancelled";
    }
  }
  s.queue = s.queue.filter(
    (id) => s.matches[id] && s.matches[id].status === "waiting" && s.matches[id].kind === "public",
  );
}

function activeMatchFor(s, token) {
  let m = s.matches[s.players[token]] || null;
  if (!m || (m.status !== "waiting" && m.status !== "playing")) {
    const mine = Object.values(s.matches)
      .filter(
        (x) =>
          (x.p1.token === token || (x.p2 && x.p2.token === token)) &&
          (x.status === "waiting" || x.status === "playing"),
      )
      .sort((a, b) => a.id - b.id);
    m = mine.find((x) => x.status === "playing") || mine[mine.length - 1] || null;
    if (m) s.players[token] = m.id;
  }
  if (!m) return null;
  if (m.status === "waiting" && !isFreshWaiting(m)) {
    cancelWaiting(s, m);
    return null;
  }
  if (m.status === "playing" && m.startedAt && now() > m.startedAt + TOTAL_MS + 30_000) {
    maybeFinalize(s, m);
    return null;
  }
  return m;
}

function cancelOwnWaitingExcept(s, token, exceptId) {
  for (const m of Object.values(s.matches)) {
    if (m.status === "waiting" && m.p1.token === token && m.id !== exceptId) {
      cancelWaiting(s, m);
    }
  }
}

/**
 * Re-purpose the player's waiting room for the newly chosen intent
 * (public queue <-> private challenge), keeping the invite code.
 */
function refreshWaiting(s, m, args, kind) {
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
  m.p1.city = args.city.trim();
  m.p1.name = args.name?.trim() || null;
  m.p1.lastSeen = now();
  s.queue = s.queue.filter((q) => q !== m.id);
  if (kind === "public") s.queue.push(m.id);
  s.players[args.token] = m.id;
  return m;
}

/** Join the oldest fresh public waiter, whatever their city. */
function joinWaitingOpponent(s, args) {
  const waiting = Object.values(s.matches)
    .filter(
      (m) =>
        m.status === "waiting" &&
        m.kind === "public" &&
        m.p1.token !== args.token &&
        isFreshWaiting(m),
    )
    .sort((a, b) => a.id - b.id);
  const pick = waiting[0];
  return pick ? joinMatch(s, pick, args) : null;
}


// ---------- question sets (daily cache + recent avoid-list) ----------
function recentAvoidTexts(s) {
  const texts = [];
  for (const set of (s.recentSets || []).slice(0, 12)) {
    for (const q of set) texts.push(q.ar);
  }
  return texts;
}
function storeRecentSet(s, questions) {
  s.recentSets = [questions, ...(s.recentSets || [])].slice(0, 12);
}

const actions = {
  findMatch(s, args) {
    cleanupMatches(s);
    const mine = activeMatchFor(s, args.token);
    if (mine && mine.status === "playing") {
      const me = mine.p1.token === args.token ? mine.p1 : mine.p2;
      if (me) me.lastSeen = now();
      return stateFor(s, mine, args.token);
    }
    if (mine && mine.status === "waiting") {
      // Never just hand the waiting room back (that is how two searchers
      // stayed invisible to each other): refresh it into the public queue,
      // then merge with any other waiting player.
      const refreshed = refreshWaiting(s, mine, args, "public");
      cancelOwnWaitingExcept(s, args.token, refreshed.id);
      const joined = joinWaitingOpponent(s, args);
      if (joined) {
        cancelWaiting(s, refreshed);
        return stateFor(s, joined, args.token);
      }
      return stateFor(s, refreshed, args.token);
    }
    const joined = joinWaitingOpponent(s, args);
    if (joined) return stateFor(s, joined, args.token);
    return stateFor(s, createMatch(s, args, "public"), args.token);
  },

  createChallenge(s, args) {
    cleanupMatches(s);
    const mine = activeMatchFor(s, args.token);
    if (mine && mine.status === "playing") return stateFor(s, mine, args.token);
    if (mine && mine.status === "waiting") {
      const refreshed = refreshWaiting(s, mine, args, "challenge");
      cancelOwnWaitingExcept(s, args.token, refreshed.id);
      return stateFor(s, refreshed, args.token);
    }
    return stateFor(s, createMatch(s, args, "challenge"), args.token);
  },

  joinChallenge(s, args) {
    cleanupMatches(s);
    const m = s.matches[s.codes[String(args.code).trim().toUpperCase()]];
    if (!m || m.status === "cancelled" || m.status === "done") {
      return { ...emptyState(), error: "not_found" };
    }
    if (m.p1.token === args.token || (m.p2 && m.p2.token === args.token)) {
      return { ...stateFor(s, m, args.token), error: "own" };
    }
    if (m.status !== "waiting" || m.p2) return { ...emptyState(), error: "full" };
    const mine = activeMatchFor(s, args.token);
    if (mine && mine.status === "playing") return { ...emptyState(), error: "full" };
    const joined = joinMatch(s, m, args);
    if (mine && mine.status === "waiting") cancelWaiting(s, mine);
    cancelOwnWaitingExcept(s, args.token, joined.id);
    return { ...stateFor(s, joined, args.token), error: null };
  },

  matchmakingStatus(s) {
    cleanupMatches(s);
    const presence = presenceCounts(s, null);
    return {
      playersOnline: presence.playersOnline,
      searchingCount: presence.searchingCount,
      serverNow: now(),
    };
  },

  matchState(s, args) {
    const m = s.matches[args.matchId];
    if (!m) return emptyState();
    const me = m.p1.token === args.token ? m.p1 : m.p2 && m.p2.token === args.token ? m.p2 : null;
    // Only the two participants may read a match (ids are sequential).
    if (!me) return emptyState();
    me.lastSeen = now();
    return stateFor(s, maybeFinalize(s, m), args.token);
  },

  submitAnswer(s, args) {
    const m = s.matches[args.matchId];
    if (!m) return emptyState();
    const me = m.p1.token === args.token ? m.p1 : m.p2 && m.p2.token === args.token ? m.p2 : null;
    if (!me) return emptyState();
    if (m.status === "playing" && m.startedAt) {
      const roundStart = m.startedAt + args.qIndex * ROUND_MS;
      const answerEnd = roundStart + ANSWER_MS;
      // Accept during the answer window (+2s network grace); a late
      // timeout report (0 points) is accepted until the round ends.
      const inWindow = now() >= roundStart - 1500 && now() <= answerEnd + 2000;
      const lateZero = args.points === 0 && now() <= roundStart + ROUND_MS + 2000;
      if ((inWindow || lateZero) && me.answers[args.qIndex] === null) {
        const remaining = Math.max(0, (answerEnd - now()) / 1000);
        const cap = now() > answerEnd ? 0 : 100 + Math.ceil(remaining) * 5 + 5;
        me.answers[args.qIndex] = Math.min(args.points, cap);
        me.score = me.answers.reduce((sum, a) => sum + (a ?? 0), 0);
        me.lastSeen = now();
      }
    }
    return stateFor(s, maybeFinalize(s, m), args.token);
  },

  cancelMatch(s, args) {
    const m = s.matches[args.matchId];
    if (m && m.status === "waiting" && m.p1.token === args.token) {
      m.status = "cancelled";
      s.queue = s.queue.filter((q) => q !== m.id);
      return { ok: true };
    }
    return { ok: false };
  },

  // AI generation itself runs in the Worker entry (outside this serialized
  // Durable Object) when a key is configured: the first call returns
  // {needsAi, seed, avoid}, the Worker generates and calls back with
  // aiQuestions (or allowBank after a failure). Without a key the client
  // call arrives with allowBank unset and the rotating bank answers.
  generateQuestionSet(s, args) {
    s.dailyQuestions = s.dailyQuestions || {};
    s.recentSets = s.recentSets || [];
    s.genRate = s.genRate || {};
    let match = null;
    let mode = args.mode || "free";
    let dateKey = args.dateKey;
    let seen = args.seenIds || [];
    let seed = `training:${args.token}:${now()}`;
    if (args.matchId) {
      match = s.matches[args.matchId];
      if (!match || (match.p1.token !== args.token && !(match.p2 && match.p2.token === args.token))) {
        return { questions: [], source: "bank", state: null };
      }
      if (match.questions) {
        return {
          questions: match.questions,
          source: match.questionsSource || "bank",
          state: stateFor(s, match, args.token),
        };
      }
      mode = match.mode;
      dateKey = match.dateKey || dateKey;
      seen = [...(match.p1Seen || []), ...seen];
      seed = `match:${match.id}:${match.seed}`;
    } else if (mode === "free") {
      const last = s.genRate[args.token] || 0;
      if (now() - last < 15_000 && !args.aiQuestions) {
        return {
          questions: pickBankQuestions(seed, seen),
          source: "bank",
          state: null,
        };
      }
      if (!args.aiQuestions) s.genRate[args.token] = now();
    }

    let set = null;
    if (mode === "daily") {
      const cached = s.dailyQuestions[dateKey];
      if (cached?.questions?.length === 5) {
        set = cached;
      } else if (args.aiQuestions) {
        set = { questions: args.aiQuestions, source: "ai" };
        s.dailyQuestions[dateKey] = set;
        storeRecentSet(s, set.questions);
      } else if (args.allowBank === false) {
        return { needsAi: true, seed: `daily:${dateKey}`, avoid: recentAvoidTexts(s), questions: [], source: "bank", state: null };
      } else {
        set = { questions: pickBankQuestions(`daily:${dateKey}`, []), source: "bank" };
        s.dailyQuestions[dateKey] = set;
        storeRecentSet(s, set.questions);
      }
    } else if (args.aiQuestions) {
      set = { questions: args.aiQuestions, source: "ai" };
      storeRecentSet(s, set.questions);
    } else if (args.allowBank === false) {
      return { needsAi: true, seed, avoid: recentAvoidTexts(s), questions: [], source: "bank", state: null };
    } else {
      set = { questions: pickBankQuestions(seed, seen), source: "bank" };
      storeRecentSet(s, set.questions);
    }

    if (match) {
      if (
        !match.questions &&
        (match.status === "waiting" ||
          (match.status === "playing" && match.startedAt && now() < match.startedAt))
      ) {
        match.questions = set.questions;
        match.questionsSource = set.source;
        if (match.status === "playing") match.startedAt = now() + 2_500;
      }
      const state = stateFor(s, match, args.token);
      return {
        questions: state.questions.length ? state.questions : set.questions,
        source: state.questionsSource || set.source,
        state,
      };
    }
    return { questions: set.questions, source: set.source, state: null };
  },

  submitCityBattle(s, args) {
    const dateKey = args.dateKey || utcDateKey();
    awardCity(s, {
      city: args.city.trim(), dateKey, points: args.points,
      correct: args.correct || 0, won: Boolean(args.won), token: args.token,
    });
    return { rows: cityBoard(s, dateKey, 20) };
  },

  cityLeaderboard(s, args) {
    const key = args.scope === "all" ? "all" : args.dateKey || utcDateKey();
    return { rows: cityBoard(s, key, args.limit || 20) };
  },

  submitScore(s, args) {
    const id = ++s.scoreSeq;
    const row = {
      id, city: args.city.trim(), name: args.name?.trim() || null, score: args.score,
      mode: args.mode, dateKey: args.dateKey, dabs: args.dabs,
      created_at: new Date().toISOString(),
    };
    (s.scores[args.dateKey] || (s.scores[args.dateKey] = [])).push(row);
    return { id };
  },

  leaderboard(s, args) {
    const all = (s.scores[args.dateKey] || []).filter((r) => r.mode === "daily");
    const rows = all
      .filter((r) => !args.city || r.city === args.city)
      .sort((a, b) => b.score - a.score || a.dabs - b.dabs || a.id - b.id)
      .slice(0, args.limit || 20)
      .map(({ mode, dateKey, ...rest }) => rest);
    return { rows, totalToday: all.length };
  },

  submitRareAnswers(s, args) {
    const counts = [];
    for (const a of args.answers) {
      const field = `${a.promptId}|${a.answerNorm}`;
      const count = (s.rare[field] || 0) + 1;
      s.rare[field] = count;
      counts.push({ promptId: a.promptId, count });
    }
    return { counts };
  },
};

// ---------- Durable Object: single serialized state holder ----------
export class GamesBackend {
  constructor(state) {
    this.storage = state.storage;
    this.cache = null;
  }

  async load() {
    if (!this.cache) {
      this.cache = (await this.storage.get("state")) || freshState();
    }
    return this.cache;
  }

  async fetch(request) {
    const { action, args } = await request.json();
    const fn = actions[action];
    const validate = VALIDATORS[action];
    if (!fn || !validate) {
      return Response.json({ error: `unknown action: ${action}` }, { status: 404 });
    }
    if (!validate(args || {})) {
      return Response.json({ error: "invalid_args" }, { status: 400 });
    }
    const s = await this.load();
    prune(s);
    const data = fn(s, args || {});
    await this.storage.put("state", s);
    return Response.json({ data });
  }
}

// ---------- Worker entry: CORS + routing ----------
function corsHeaders(request, env) {
  const origin = request.headers.get("Origin");
  const allowed = (env.ALLOWED_ORIGINS || DEFAULT_ORIGINS)
    .split(",")
    .map((o) => o.trim())
    .filter(Boolean);
  const headers = { Vary: "Origin" };
  if (origin && (allowed.includes("*") || allowed.includes(origin))) {
    headers["Access-Control-Allow-Origin"] = origin;
    headers["Access-Control-Allow-Methods"] = "POST, GET, OPTIONS";
    headers["Access-Control-Allow-Headers"] = "Content-Type";
    headers["Access-Control-Max-Age"] = "86400";
  }
  return headers;
}

export default {
  async fetch(request, env) {
    const cors = corsHeaders(request, env);
    const url = new URL(request.url);

    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: cors });
    }
    if (request.method === "GET" && (url.pathname === "/" || url.pathname === "/health")) {
      return Response.json(
        { ok: true, service: "madinatak-azka-api", actions: Object.keys(actions) },
        { headers: cors },
      );
    }
    if (request.method !== "POST" || (url.pathname !== "/actions" && url.pathname !== "/")) {
      return Response.json({ error: "not_found" }, { status: 404, headers: cors });
    }
    const body = await request.text();
    if (body.length > 16_384) {
      return Response.json({ error: "payload_too_large" }, { status: 413, headers: cors });
    }
    try {
      JSON.parse(body);
    } catch {
      return Response.json({ error: "invalid_json" }, { status: 400, headers: cors });
    }
    const stub = env.GAMES.get(env.GAMES.idFromName("main"));
    const callBackend = (payload) =>
      stub.fetch("https://games-backend/actions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
    const parsed = JSON.parse(body);
    let res;
    if (
      parsed.action === "generateQuestionSet" &&
      (env.GEMINI_API_KEY || env.OPENAI_API_KEY)
    ) {
      // Ask the DO first: cached/attached sets return immediately; only a
      // genuine miss comes back as needsAi, generated here so the DO (and
      // every live match) never blocks on the AI call.
      const first = await callBackend({
        action: parsed.action,
        args: { ...(parsed.args || {}), allowBank: false },
      });
      const firstBody = await first.clone().json().catch(() => null);
      if (firstBody?.data?.needsAi) {
        const ai = await aiGenerateQuestions(firstBody.data.seed, firstBody.data.avoid, env);
        res = await callBackend({
          action: parsed.action,
          args: ai
            ? { ...(parsed.args || {}), aiQuestions: ai }
            : { ...(parsed.args || {}), allowBank: true },
        });
      } else {
        res = first;
      }
    } else {
      res = await callBackend(parsed);
    }
    const out = new Response(res.body, res);
    for (const [k, v] of Object.entries(cors)) out.headers.set(k, v);
    return out;
  },
};
