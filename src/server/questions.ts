// «أذكى مدينة» questions.
//
// Primary source: fresh AI-generated sets from the server (see
// generateQuestionSet in server/src/actions.ts) — a new set per match, one
// shared set per day in daily mode, same questions for both players.
// This file is the fallback: a large rotating bank (200 bilingual
// questions, 10 categories, mixed difficulty) picked avoiding every
// question the player has already seen, so repeats only start after the
// whole bank has cycled. The same file is copied to server/src/questions.ts
// and its bank is injected into api/actions.js + worker/src/index.js by
// scripts/sync-questions.py — edit the bank here only.

export type Category =
  | "geography"
  | "science"
  | "history"
  | "sports"
  | "arts"
  | "nature"
  | "technology"
  | "math"
  | "food"
  | "culture";

export type Difficulty = "easy" | "medium" | "hard";

export interface Question {
  id: string;
  category: Category;
  difficulty: Difficulty;
  ar: string;
  en: string;
  optionsAr: string[];
  optionsEn: string[];
  correct: number;
}

export const CATEGORY_LABELS: Record<Category, { ar: string; en: string; icon: string }> = {
  geography: { ar: "جغرافيا", en: "Geography", icon: "🌍" },
  science: { ar: "علوم", en: "Science", icon: "🔬" },
  history: { ar: "تاريخ", en: "History", icon: "🏛️" },
  sports: { ar: "رياضة", en: "Sports", icon: "⚽" },
  arts: { ar: "فن وأدب", en: "Arts", icon: "🎨" },
  nature: { ar: "طبيعة", en: "Nature", icon: "🦁" },
  technology: { ar: "تقنية", en: "Technology", icon: "💻" },
  math: { ar: "رياضيات", en: "Math", icon: "➗" },
  food: { ar: "طعام", en: "Food", icon: "🍽️" },
  culture: { ar: "ثقافة", en: "Culture", icon: "🎭" },
};

export const DIFFICULTY_LABELS: Record<Difficulty, { ar: string; en: string }> = {
  easy: { ar: "سهل", en: "Easy" },
  medium: { ar: "متوسط", en: "Medium" },
  hard: { ar: "صعب", en: "Hard" },
};

type BankTuple = [string, Category, Difficulty, string, string, string[], string[], number];

// <QUESTION_BANK>
const BANK_TUPLES: BankTuple[] = [
  // ---- geography ----
  ["geo01","geography","easy","ما عاصمة اليابان؟","What is the capital of Japan?",["طوكيو","كيوتو","أوساكا","ناغويا"],["Tokyo","Kyoto","Osaka","Nagoya"],0],
  ["geo02","geography","easy","ما أكبر محيط في العالم؟","What is the largest ocean on Earth?",["الأطلسي","الهندي","المتجمد الشمالي","الهادئ"],["Atlantic","Indian","Arctic","Pacific"],3],
  ["geo03","geography","easy","ما أطول نهر في العالم؟","What is the longest river in the world?",["الأمازون","النيل","اليانغتسي","الميسيسيبي"],["Amazon","Nile","Yangtze","Mississippi"],1],
  ["geo04","geography","easy","في أي قارة تقع مصر؟","On which continent is Egypt?",["آسيا","أوروبا","أفريقيا","أمريكا الجنوبية"],["Asia","Europe","Africa","South America"],2],
  ["geo05","geography","easy","ما عاصمة فرنسا؟","What is the capital of France?",["لندن","باريس","روما","مدريد"],["London","Paris","Rome","Madrid"],1],
  ["geo06","geography","easy","ما أكبر دولة في العالم من حيث المساحة؟","What is the largest country by area?",["كندا","الصين","روسيا","أمريكا"],["Canada","China","Russia","USA"],2],
  ["geo07","geography","easy","ما البحر الذي يفصل بين السعودية وأفريقيا؟","Which sea separates Saudi Arabia from Africa?",["الخليج العربي","البحر الأحمر","بحر العرب","البحر المتوسط"],["Arabian Gulf","Red Sea","Arabian Sea","Mediterranean Sea"],1],
  ["geo08","geography","medium","ما عاصمة أستراليا؟","What is the capital of Australia?",["سيدني","ملبورن","كانبرا","بيرث"],["Sydney","Melbourne","Canberra","Perth"],2],
  ["geo09","geography","medium","ما أكبر صحراء حارة في العالم؟","What is the largest hot desert in the world?",["الربع الخالي","الصحراء الكبرى","غوبي","كالاهاري"],["Empty Quarter","Sahara","Gobi","Kalahari"],1],
  ["geo10","geography","medium","ما عاصمة كندا؟","What is the capital of Canada?",["تورونتو","فانكوفر","أوتاوا","مونتريال"],["Toronto","Vancouver","Ottawa","Montreal"],2],
  ["geo11","geography","medium","أي دولة تضم أكبر عدد من الجزر؟","Which country has the most islands?",["إندونيسيا","السويد","الفلبين","اليابان"],["Indonesia","Sweden","Philippines","Japan"],1],
  ["geo12","geography","medium","ما أعمق نقطة في محيطات العالم؟","What is the deepest point in Earth's oceans?",["خندق ماريانا","خندق تونغا","خندق بورتوريكو","خندق جاوة"],["Mariana Trench","Tonga Trench","Puerto Rico Trench","Java Trench"],0],
  ["geo13","geography","medium","ما الدولة الوحيدة التي تقع في قارتين ويمر بها خط الاستواء ومدار الجدي؟","Which country lies on both the Equator and the Tropic of Capricorn?",["البرازيل","إندونيسيا","كينيا","أستراليا"],["Brazil","Indonesia","Kenya","Australia"],0],
  ["geo14","geography","medium","ما عاصمة نيوزيلندا؟","What is the capital of New Zealand?",["أوكلاند","ويلينغتون","كرايستشيرش","هاميلتون"],["Auckland","Wellington","Christchurch","Hamilton"],1],
  ["geo15","geography","medium","أي نهر يمر بمدينة بغداد؟","Which river flows through Baghdad?",["الفرات","دجلة","النيل","الأردن"],["Euphrates","Tigris","Nile","Jordan"],1],
  ["geo16","geography","hard","ما أصغر دولة في العالم من حيث المساحة؟","What is the smallest country in the world by area?",["موناكو","الفاتيكان","سان مارينو","ليختنشتاين"],["Monaco","Vatican City","San Marino","Liechtenstein"],1],
  ["geo17","geography","hard","ما عاصمة منغوليا؟","What is the capital of Mongolia?",["أستانا","أولان باتور","بيشكيك","دوشنبه"],["Astana","Ulaanbaatar","Bishkek","Dushanbe"],1],
  ["geo18","geography","hard","أي دولة لديها أطول ساحل في العالم؟","Which country has the longest coastline?",["روسيا","أستراليا","كندا","إندونيسيا"],["Russia","Australia","Canada","Indonesia"],2],
  ["geo19","geography","hard","ما المضيق الذي يفصل بين إسبانيا والمغرب؟","Which strait separates Spain from Morocco?",["مضيق جبل طارق","مضيق البوسفور","مضيق ملقا","مضيق هرمز"],["Strait of Gibraltar","Bosphorus","Strait of Malacca","Strait of Hormuz"],0],
  ["geo20","geography","hard","ما أعلى شلال في العالم؟","What is the tallest waterfall in the world?",["نياغارا","فيكتوريا","آنخل","إغوازو"],["Niagara","Victoria","Angel","Iguazu"],2],
  // ---- science ----
  ["sci01","science","easy","ما الرمز الكيميائي للماء؟","What is the chemical formula of water?",["CO2","H2O","O2","NaCl"],["CO2","H2O","O2","NaCl"],1],
  ["sci02","science","easy","ما أكبر كوكب في المجموعة الشمسية؟","What is the largest planet in the solar system?",["زحل","المريخ","المشتري","نبتون"],["Saturn","Mars","Jupiter","Neptune"],2],
  ["sci03","science","easy","ما الكوكب الملقب بالكوكب الأحمر؟","Which planet is called the Red Planet?",["الزهرة","المريخ","عطارد","زحل"],["Venus","Mars","Mercury","Saturn"],1],
  ["sci04","science","easy","عند أي درجة يغلي الماء عند مستوى سطح البحر؟","At what temperature does water boil at sea level?",["90°","100°","110°","120°"],["90°C","100°C","110°C","120°C"],1],
  ["sci05","science","easy","ما الغاز الذي نتنفسه للبقاء على قيد الحياة؟","Which gas do we breathe to stay alive?",["ثاني أكسيد الكربون","الأكسجين","النيتروجين","الهيدروجين"],["Carbon dioxide","Oxygen","Nitrogen","Hydrogen"],1],
  ["sci06","science","easy","كم عدد أرجل العنكبوت؟","How many legs does a spider have?",["6","8","10","12"],["6","8","10","12"],1],
  ["sci07","science","easy","ما أقرب نجم إلى الأرض؟","What is the closest star to Earth?",["الشمس","نجم الشمال","سيريوس","القمر"],["The Sun","North Star","Sirius","The Moon"],0],
  ["sci08","science","medium","ما الرمز الكيميائي للذهب؟","What is the chemical symbol for gold?",["Ag","Au","Fe","Pb"],["Ag","Au","Fe","Pb"],1],
  ["sci09","science","medium","ما العضو الذي يضخ الدم في الجسم؟","Which organ pumps blood around the body?",["الكبد","القلب","الرئة","الكلى"],["Liver","Heart","Lung","Kidney"],1],
  ["sci10","science","medium","كم عدد عظام جسم الإنسان البالغ تقريباً؟","About how many bones are in an adult human body?",["106","206","306","406"],["106","206","306","406"],1],
  ["sci11","science","medium","ما سرعة الضوء تقريباً في الثانية؟","About how fast does light travel per second?",["300 ألف كم","30 ألف كم","3 آلاف كم","مليون كم"],["300,000 km","30,000 km","3,000 km","1,000,000 km"],0],
  ["sci12","science","medium","أي كوكب لديه حلقات مشهورة حوله؟","Which planet is famous for its rings?",["المريخ","زحل","الزهرة","عطارد"],["Mars","Saturn","Venus","Mercury"],1],
  ["sci13","science","medium","ما وحدة قياس القوة؟","What is the unit of force?",["الواط","النيوتن","الجول","الأمبير"],["Watt","Newton","Joule","Ampere"],1],
  ["sci14","science","medium","ما الغاز الذي تمتصه النباتات لصنع غذائها؟","Which gas do plants absorb to make food?",["الأكسجين","النيتروجين","ثاني أكسيد الكربون","الهيدروجين"],["Oxygen","Nitrogen","Carbon dioxide","Hydrogen"],2],
  ["sci15","science","medium","ما أصغر وحدة في المادة تحتفظ بخصائص العنصر؟","What is the smallest unit of an element?",["الجزيء","الذرة","الخلية","البروتون"],["Molecule","Atom","Cell","Proton"],1],
  ["sci16","science","hard","ما العنصر الأكثر وفرة في الكون؟","What is the most abundant element in the universe?",["الأكسجين","الكربون","الهيدروجين","الهيليوم"],["Oxygen","Carbon","Hydrogen","Helium"],2],
  ["sci17","science","hard","كم تستغرق أشعة الشمس للوصول إلى الأرض تقريباً؟","About how long does sunlight take to reach Earth?",["8 ثوانٍ","8 دقائق","80 دقيقة","8 ساعات"],["8 seconds","8 minutes","80 minutes","8 hours"],1],
  ["sci18","science","hard","ما اسم العملية التي تصنع بها النباتات غذاءها؟","What is the process plants use to make food called?",["التنفس","البناء الضوئي","التخمر","التبخر"],["Respiration","Photosynthesis","Fermentation","Evaporation"],1],
  ["sci19","science","hard","أي جسيم يحمل شحنة كهربائية سالبة؟","Which particle carries a negative electric charge?",["البروتون","النيوترون","الإلكترون","الفوتون"],["Proton","Neutron","Electron","Photon"],2],
  ["sci20","science","hard","ما درجة حرارة الصفر المطلق بالدرجة المئوية؟","What is absolute zero in Celsius?",["-100°","-273°","-373°","0°"],["-100°C","-273°C","-373°C","0°C"],1],
  // ---- history ----
  ["his01","history","easy","من أول إنسان مشى على القمر؟","Who was the first person to walk on the Moon?",["يوري غاغارين","نيل أرمسترونغ","باز ألدرين","مايكل كولينز"],["Yuri Gagarin","Neil Armstrong","Buzz Aldrin","Michael Collins"],1],
  ["his02","history","easy","في أي بلد بنيت الأهرامات الشهيرة؟","In which country were the famous pyramids built?",["المكسيك","مصر","الصين","بيرو"],["Mexico","Egypt","China","Peru"],1],
  ["his03","history","easy","من رسم لوحة الموناليزا؟","Who painted the Mona Lisa?",["بيكاسو","ليوناردو دافنشي","فان غوخ","رامبرانت"],["Picasso","Leonardo da Vinci","Van Gogh","Rembrandt"],1],
  ["his04","history","easy","ما السفينة الشهيرة التي غرقت عام 1912؟","Which famous ship sank in 1912?",["لوسيتانيا","تيتانيك","كوين ماري","بيسمارك"],["Lusitania","Titanic","Queen Mary","Bismarck"],1],
  ["his05","history","easy","أي حضارة بنت الكولوسيوم؟","Which civilization built the Colosseum?",["اليونان","الرومان","الفرس","الفايكنغ"],["Greeks","Romans","Persians","Vikings"],1],
  ["his06","history","easy","في أي عام هبط الإنسان على القمر أول مرة؟","In which year did humans first land on the Moon?",["1959","1969","1979","1989"],["1959","1969","1979","1989"],1],
  ["his07","history","easy","ما أقدم جامعة في العالم ما تزال تعمل؟","What is the oldest university still operating?",["أكسفورد","القرويين","بولونيا","الأزهر"],["Oxford","Al-Qarawiyyin","Bologna","Al-Azhar"],1],
  ["his08","history","medium","متى افتتحت قناة السويس؟","When was the Suez Canal opened?",["1769","1869","1969","1901"],["1769","1869","1969","1901"],1],
  ["his09","history","medium","من أول من طار بطائرة بمحرك؟","Who made the first powered airplane flight?",["الأخوان رايت","تشارلز ليندبرغ","أميليا إيرهارت","لويس بليريو"],["Wright brothers","Charles Lindbergh","Amelia Earhart","Louis Blériot"],0],
  ["his10","history","medium","في أي عام سقط جدار برلين؟","In which year did the Berlin Wall fall?",["1979","1989","1999","1969"],["1979","1989","1999","1969"],1],
  ["his11","history","medium","من القائد الذي أسس مدينة بغداد؟","Which caliph founded Baghdad?",["هارون الرشيد","أبو جعفر المنصور","المأمون","عمر بن الخطاب"],["Harun al-Rashid","Abu Jaafar al-Mansur","Al-Ma'mun","Umar ibn al-Khattab"],1],
  ["his12","history","medium","متى بني برج إيفل؟","When was the Eiffel Tower completed?",["1789","1889","1989","1939"],["1789","1889","1989","1939"],1],
  ["his13","history","medium","أي إمبراطورية بنت سور الصين العظيم بصورته المعروفة؟","Which dynasty built the Great Wall of China as we know it?",["هان","مينغ","تشينغ","تانغ"],["Han","Ming","Qing","Tang"],1],
  ["his14","history","medium","من أول امرأة تفوز بجائزة نوبل؟","Who was the first woman to win a Nobel Prize?",["ماري كوري","روزاليند فرانكلين","آدا لوفلايس","فلورنس نايتينغيل"],["Marie Curie","Rosalind Franklin","Ada Lovelace","Florence Nightingale"],0],
  ["his15","history","medium","في أي عام اكتشفت مقبرة توت عنخ آمون؟","In which year was Tutankhamun's tomb discovered?",["1822","1922","2022","1722"],["1822","1922","2022","1722"],1],
  ["his16","history","hard","من وضع أسس علم الجبر؟","Who founded algebra as a discipline?",["ابن سينا","الخوارزمي","ابن الهيثم","البيروني"],["Ibn Sina","Al-Khwarizmi","Ibn al-Haytham","Al-Biruni"],1],
  ["his17","history","hard","في أي عام بدأت الحرب العالمية الأولى؟","In which year did World War I begin?",["1904","1914","1924","1939"],["1904","1914","1924","1939"],1],
  ["his18","history","hard","ما أول قمر صناعي أطلق إلى الفضاء؟","What was the first artificial satellite?",["إكسبلورر 1","سبوتنيك 1","فانغارد","تلستار"],["Explorer 1","Sputnik 1","Vanguard","Telstar"],1],
  ["his19","history","hard","من أول من وضع خريطة دقيقة للعالم في العصر الذهبي الإسلامي؟","Who drew a famous early world map in the Islamic Golden Age?",["الإدريسي","ابن بطوطة","المسعودي","ياقوت الحموي"],["Al-Idrisi","Ibn Battuta","Al-Masudi","Yaqut al-Hamawi"],0],
  ["his20","history","hard","في أي عام تأسست الأمم المتحدة؟","In which year was the United Nations founded?",["1919","1945","1955","1965"],["1919","1945","1955","1965"],1],
  // ---- sports ----
  ["spo01","sports","easy","كم لاعباً في فريق كرة القدم داخل الملعب؟","How many players does a football team field?",["9","10","11","12"],["9","10","11","12"],2],
  ["spo02","sports","easy","كل كم سنة تقام الألعاب الأولمبية الصيفية؟","How often are the Summer Olympics held?",["كل سنتين","كل 4 سنوات","كل 5 سنوات","كل 3 سنوات"],["Every 2 years","Every 4 years","Every 5 years","Every 3 years"],1],
  ["spo03","sports","easy","في أي رياضة يستخدم مصطلح «ضربة قاضية»؟","In which sport is a 'knockout' used?",["التنس","الملاكمة","الغولف","السباحة"],["Tennis","Boxing","Golf","Swimming"],1],
  ["spo04","sports","easy","كم عدد حلقات الشعار الأولمبي؟","How many rings are in the Olympic logo?",["4","5","6","7"],["4","5","6","7"],1],
  ["spo05","sports","easy","ما الرياضة التي تلعب بكرة برتقالية وسلة؟","Which sport uses an orange ball and a hoop?",["كرة اليد","كرة السلة","الكرة الطائرة","البيسبول"],["Handball","Basketball","Volleyball","Baseball"],1],
  ["spo06","sports","easy","كم دقيقة مدة مباراة كرة القدم الأصلية؟","How long is a standard football match?",["80 دقيقة","90 دقيقة","100 دقيقة","60 دقيقة"],["80 minutes","90 minutes","100 minutes","60 minutes"],1],
  ["spo07","sports","easy","في أي بلد نشأت رياضة الجودو؟","In which country did judo originate?",["الصين","اليابان","كوريا","تايلاند"],["China","Japan","Korea","Thailand"],1],
  ["spo08","sports","medium","أي منتخب فاز بأول كأس عالم لكرة القدم عام 1930؟","Which team won the first FIFA World Cup in 1930?",["البرازيل","الأوروغواي","الأرجنتين","إيطاليا"],["Brazil","Uruguay","Argentina","Italy"],1],
  ["spo09","sports","medium","كم طول سباق الماراثون تقريباً؟","About how long is a marathon?",["26 كم","42 كم","32 كم","52 كم"],["26 km","42 km","32 km","52 km"],1],
  ["spo10","sports","medium","في أي رياضة يتنافس اللاعبون على كأس ديفيز؟","In which sport is the Davis Cup contested?",["الغولف","التنس","الكريكيت","الرجبي"],["Golf","Tennis","Cricket","Rugby"],1],
  ["spo11","sports","medium","كم عدد لاعبي فريق كرة السلة داخل الملعب؟","How many basketball players are on court per team?",["4","5","6","7"],["4","5","6","7"],1],
  ["spo12","sports","medium","أي دولة استضافت أولمبياد 2016؟","Which country hosted the 2016 Olympics?",["الصين","البرازيل","بريطانيا","اليابان"],["China","Brazil","UK","Japan"],1],
  ["spo13","sports","medium","ما أسرع سباق سباحة من حيث الأسلوب عادة؟","Which swimming stroke is generally the fastest?",["الصدر","الظهر","الحرة","الفراشة"],["Breaststroke","Backstroke","Freestyle","Butterfly"],2],
  ["spo14","sports","medium","كم حفرة في جولة الغولف القياسية؟","How many holes are in a standard golf round?",["9","18","12","24"],["9","18","12","24"],1],
  ["spo15","sports","medium","في أي عام أقيمت أول ألعاب أولمبية حديثة؟","In which year were the first modern Olympics held?",["1896","1900","1924","1869"],["1896","1900","1924","1869"],0],
  ["spo16","sports","hard","أي منتخب فاز بكأس العالم لكرة القدم أكثر مرة؟","Which country has won the FIFA World Cup most often?",["ألمانيا","البرازيل","الأرجنتين","إيطاليا"],["Germany","Brazil","Argentina","Italy"],1],
  ["spo17","sports","hard","كم يبلغ ارتفاع سلة كرة السلة عن الأرض؟","How high is a basketball hoop?",["2.75 م","3.05 م","3.25 م","2.95 م"],["2.75 m","3.05 m","3.25 m","2.95 m"],1],
  ["spo18","sports","hard","من أول عداء كسر حاجز الأربع دقائق في سباق الميل؟","Who first ran a mile in under four minutes?",["روجر بانيستر","سيباستيان كو","هشام الكروج","نور الدين مرسلي"],["Roger Bannister","Sebastian Coe","Hicham El Guerrouj","Noureddine Morceli"],0],
  ["spo19","sports","hard","في أي رياضة تمنح جائزة «الكرة الذهبية»؟","In which sport is the Ballon d'Or awarded?",["كرة السلة","كرة القدم","التنس","الفورمولا 1"],["Basketball","Football","Tennis","Formula 1"],1],
  ["spo20","sports","hard","كم عدد أشواط مباراة الكرة الطائرة للفوز بالمباراة؟","How many sets must a volleyball team win to take the match?",["2","3","4","5"],["2","3","4","5"],1],

  // ---- arts ----
  ["art01","arts","easy","من كتب مسرحية «روميو وجولييت»؟","Who wrote Romeo and Juliet?",["تشارلز ديكنز","ويليام شكسبير","جين أوستن","مارك توين"],["Charles Dickens","William Shakespeare","Jane Austen","Mark Twain"],1],
  ["art02","arts","easy","كم عدد أوتار الغيتار القياسي؟","How many strings does a standard guitar have?",["4","5","6","7"],["4","5","6","7"],2],
  ["art03","arts","easy","من مؤلف رواية «البؤساء»؟","Who wrote Les Misérables?",["فيكتور هوغو","ألكسندر دوما","إميل زولا","بلزاك"],["Victor Hugo","Alexandre Dumas","Émile Zola","Balzac"],0],
  ["art04","arts","easy","ما الآلة الموسيقية ذات المفاتيح السوداء والبيضاء؟","Which instrument has black and white keys?",["الكمان","البيانو","العود","الناي"],["Violin","Piano","Oud","Flute"],1],
  ["art05","arts","easy","من رسم لوحة «ليلة النجوم»؟","Who painted The Starry Night?",["كلود مونيه","فينسنت فان غوخ","بابلو بيكاسو","سلفادور دالي"],["Claude Monet","Vincent van Gogh","Pablo Picasso","Salvador Dalí"],1],
  ["art06","arts","easy","ما لون ينتج عن خلط الأزرق والأصفر؟","What color do blue and yellow make?",["بنفسجي","أخضر","برتقالي","بني"],["Purple","Green","Orange","Brown"],1],
  ["art07","arts","easy","من الشاعر صاحب «المعلقة» التي تبدأ بـ«قفا نبك»؟","Which poet wrote the ode beginning 'Qifa nabki'?",["عنترة بن شداد","امرؤ القيس","زهير بن أبي سلمى","طرفة بن العبد"],["Antarah ibn Shaddad","Imru' al-Qais","Zuhayr ibn Abi Sulma","Tarfah ibn al-Abd"],1],
  ["art08","arts","medium","من مؤلف سيمفونية «نشيد الفرح»؟","Who composed the 'Ode to Joy' symphony?",["موزارت","بيتهوفن","باخ","شوبان"],["Mozart","Beethoven","Bach","Chopin"],1],
  ["art09","arts","medium","ما أقدم ملحمة أدبية معروفة؟","What is the oldest known epic poem?",["الإلياذة","ملحمة جلجامش","الأوديسة","الإنيادة"],["Iliad","Epic of Gilgamesh","Odyssey","Aeneid"],1],
  ["art10","arts","medium","من كتب «ألف ليلة وليلة»؟","Who wrote One Thousand and One Nights?",["مؤلف واحد معروف","حكايات شعبية جمعت عبر قرون","ابن خلدون","الجاحظ"],["A single known author","Folk tales collected over centuries","Ibn Khaldun","Al-Jahiz"],1],
  ["art11","arts","medium","أي فنان اشتهر بالمدرسة التكعيبية؟","Which artist is famous for Cubism?",["بيكاسو","ماتيس","رينوار","ديغا"],["Picasso","Matisse","Renoir","Degas"],0],
  ["art12","arts","medium","من مؤلف رواية «مئة عام من العزلة»؟","Who wrote One Hundred Years of Solitude?",["خورخي لويس بورخيس","غابرييل غارسيا ماركيز","بابلو نيرودا","إيزابيل الليندي"],["Jorge Luis Borges","Gabriel García Márquez","Pablo Neruda","Isabel Allende"],1],
  ["art13","arts","medium","كم عدد سيمفونيات بيتهوفن؟","How many symphonies did Beethoven compose?",["7","9","5","12"],["7","9","5","12"],1],
  ["art14","arts","medium","من الشاعر العربي الملقب بـ«شاعر النيل»؟","Which Arab poet is known as the 'Poet of the Nile'?",["أحمد شوقي","حافظ إبراهيم","نزار قباني","محمود درويش"],["Ahmed Shawqi","Hafez Ibrahim","Nizar Qabbani","Mahmoud Darwish"],1],
  ["art15","arts","medium","ما اسم الخط العربي الذي يكتب به المصحف عادة؟","Which Arabic script is traditionally used for the Quran?",["الديواني","النسخ","الرقعة","الكوفي"],["Diwani","Naskh","Ruq'ah","Kufic"],1],
  ["art16","arts","hard","من مؤلف أوبرا «عايدة»؟","Who composed the opera Aida?",["فيردي","بوتشيني","روسيني","فاغنر"],["Verdi","Puccini","Rossini","Wagner"],0],
  ["art17","arts","hard","أي رواية تبدأ بعبارة «كان يا ما كان» بالإنجليزية «Call me Ishmael»؟","Which novel begins with 'Call me Ishmael'?",["موبي ديك","القلب الواشي","هكلبيري فين","البيت الكئيب"],["Moby-Dick","The Tell-Tale Heart","Huckleberry Finn","Bleak House"],0],
  ["art18","arts","hard","من رسم سقف كنيسة سيستين؟","Who painted the Sistine Chapel ceiling?",["رافائيل","مايكل أنجلو","ليوناردو دافنشي","بوتيتشيلي"],["Raphael","Michelangelo","Leonardo da Vinci","Botticelli"],1],
  ["art19","arts","hard","ما أول فيلم رسوم متحركة طويل من ديزني؟","What was Disney's first animated feature film?",["بينوكيو","سنو وايت","بامبي","سندريلا"],["Pinocchio","Snow White","Bambi","Cinderella"],1],
  ["art20","arts","hard","من مؤلف «المقدمة» في علم الاجتماع؟","Who wrote the Muqaddimah?",["ابن خلدون","الغزالي","ابن رشد","الفارابي"],["Ibn Khaldun","Al-Ghazali","Ibn Rushd","Al-Farabi"],0],
  // ---- nature ----
  ["nat01","nature","easy","ما أسرع حيوان بري؟","What is the fastest land animal?",["الأسد","الحصان","الفهد","الغزال"],["Lion","Horse","Cheetah","Gazelle"],2],
  ["nat02","nature","easy","ما أكبر حيوان ثديي في العالم؟","What is the largest mammal in the world?",["الفيل","الحوت الأزرق","الزرافة","فرس النهر"],["Elephant","Blue whale","Giraffe","Hippo"],1],
  ["nat03","nature","easy","كم قلباً لدى الأخطبوط؟","How many hearts does an octopus have?",["1","2","3","4"],["1","2","3","4"],2],
  ["nat04","nature","easy","ما الطائر الذي لا يستطيع الطيران ويعيش في القطب الجنوبي؟","Which flightless bird lives in Antarctica?",["النعامة","البطريق","الكيوي","الإيمو"],["Ostrich","Penguin","Kiwi","Emu"],1],
  ["nat05","nature","easy","ماذا تأكل الباندا العملاقة بشكل رئيسي؟","What does the giant panda mainly eat?",["السمك","الخيزران","الحشرات","الفاكهة"],["Fish","Bamboo","Insects","Fruit"],1],
  ["nat06","nature","easy","ما الحيوان الملقب بسفينة الصحراء؟","Which animal is called the ship of the desert?",["الحصان","الجمل","الحمار","الغزال"],["Horse","Camel","Donkey","Gazelle"],1],
  ["nat07","nature","easy","كم يوماً تستغرق الأرض للدوران حول الشمس؟","How many days does Earth take to orbit the Sun?",["300","365","400","30"],["300","365","400","30"],1],
  ["nat08","nature","medium","ما أكبر طائر في العالم؟","What is the largest bird in the world?",["النسر","النعامة","القطرس","البجع"],["Eagle","Ostrich","Albatross","Pelican"],1],
  ["nat09","nature","medium","أي حيوان لديه أطول عمر معروف بين الثدييات البرية؟","Which land mammal is known for the longest lifespan?",["الفيل","السلحفاة العملاقة","الحصان","الإنسان"],["Elephant","Giant tortoise","Horse","Human"],0],
  ["nat10","nature","medium","ما اسم صغير الضفدع؟","What is a baby frog called?",["شرغوف","جرو","حمل","عجل"],["Tadpole","Puppy","Lamb","Calf"],0],
  ["nat11","nature","medium","أي شجرة تنتج الزيتون؟","Which tree produces olives?",["النخيل","الزيتون","التين","الرمان"],["Palm","Olive","Fig","Pomegranate"],1],
  ["nat12","nature","medium","ما الحيوان الوحيد الثديي القادر على الطيران؟","What is the only flying mammal?",["السنجاب الطائر","الخفاش","البومة","الغراب"],["Flying squirrel","Bat","Owl","Crow"],1],
  ["nat13","nature","medium","كم عدد أجنحة النحلة؟","How many wings does a bee have?",["2","4","6","8"],["2","4","6","8"],1],
  ["nat14","nature","medium","ما أطول حيوان بري؟","What is the tallest land animal?",["الفيل","الزرافة","الحصان","الجمل"],["Elephant","Giraffe","Horse","Camel"],1],
  ["nat15","nature","medium","أي سمكة تشتهر بقدرتها على الانتفاخ عند الخطر؟","Which fish inflates when threatened?",["سمكة المهرج","السمكة المنتفخة","القرش","التونة"],["Clownfish","Pufferfish","Shark","Tuna"],1],
  ["nat16","nature","hard","ما الحيوان صاحب أقوى عضة بين الثدييات البرية؟","Which land mammal has the strongest bite?",["الأسد","فرس النهر","الضبع","الدب القطبي"],["Lion","Hippo","Hyena","Polar bear"],1],
  ["nat17","nature","hard","كم سنة يعيش شجر الزيتون تقريباً في أقصى عمره؟","About how long can an olive tree live?",["100 سنة","أكثر من 1000 سنة","50 سنة","300 سنة"],["100 years","Over 1,000 years","50 years","300 years"],1],
  ["nat18","nature","hard","ما أصغر طائر في العالم؟","What is the smallest bird in the world?",["العصفور","الطنان النحلي","الكناري","الحسون"],["Sparrow","Bee hummingbird","Canary","Goldfinch"],1],
  ["nat19","nature","hard","أي حيوان يغير لونه ليندمج مع محيطه؟","Which animal changes color to blend in?",["الحرباء","الضفدع","الثعلب","البومة"],["Chameleon","Frog","Fox","Owl"],0],
  ["nat20","nature","hard","ما اسم مجموعة الذئاب؟","What is a group of wolves called?",["قطيع","سرب","عصابة","فريق"],["Pack","Flock","Gang","Team"],0],
  // ---- technology ----
  ["tec01","technology","easy","ماذا يعني اختصار WWW؟","What does WWW stand for?",["شبكة الويب العالمية","نظام النوافذ العالمي","شبكة لاسلكية واسعة","ويب الكلمات العالمية"],["World Wide Web","World Window System","Wide Wireless Web","World Word Web"],0],
  ["tec02","technology","easy","كم بت في البايت الواحد؟","How many bits are in a byte?",["4","8","16","32"],["4","8","16","32"],1],
  ["tec03","technology","easy","من الشركة التي تصنع هواتف آيفون؟","Which company makes the iPhone?",["سامسونغ","آبل","غوغل","هواوي"],["Samsung","Apple","Google","Huawei"],1],
  ["tec04","technology","easy","ما وحدة قياس سعة التخزين الأكبر؟","Which is the largest storage unit?",["كيلوبايت","ميغابايت","غيغابايت","تيرابايت"],["Kilobyte","Megabyte","Gigabyte","Terabyte"],3],
  ["tec05","technology","easy","ماذا يرمز اختصار CPU؟","What does CPU stand for?",["وحدة المعالجة المركزية","وحدة الطاقة المركزية","برنامج الحاسوب الموحد","وحدة الطباعة المركزية"],["Central Processing Unit","Central Power Unit","Computer Program Unit","Central Printing Unit"],0],
  ["tec06","technology","easy","أي لغة تستخدم لتنسيق صفحات الويب؟","Which language styles web pages?",["HTML","CSS","SQL","PHP"],["HTML","CSS","SQL","PHP"],1],
  ["tec07","technology","easy","من مؤسس شركة مايكروسوفت مع بول ألين؟","Who co-founded Microsoft with Paul Allen?",["ستيف جوبز","بيل غيتس","إيلون ماسك","جيف بيزوس"],["Steve Jobs","Bill Gates","Elon Musk","Jeff Bezos"],1],
  ["tec08","technology","medium","في أي عام أطلق أول آيفون؟","In which year was the first iPhone released?",["2005","2007","2009","2010"],["2005","2007","2009","2010"],1],
  ["tec09","technology","medium","من مخترع الويب؟","Who invented the World Wide Web?",["بيل غيتس","تيم بيرنرز لي","ستيف جوبز","لينوس تورفالدس"],["Bill Gates","Tim Berners-Lee","Steve Jobs","Linus Torvalds"],1],
  ["tec10","technology","medium","ماذا يعني اختصار AI؟","What does AI stand for?",["الذكاء الاصطناعي","الإنترنت المتقدم","الواجهة التلقائية","المعلومات التطبيقية"],["Artificial Intelligence","Advanced Internet","Automatic Interface","Applied Information"],0],
  ["tec11","technology","medium","أي لغة برمجة تشتهر بشعار الثعبان؟","Which programming language has a snake logo?",["جافا","بايثون","روبي","غو"],["Java","Python","Ruby","Go"],1],
  ["tec12","technology","medium","ما نظام التشغيل مفتوح المصدر الذي طوره لينوس تورفالدس؟","Which open-source OS did Linus Torvalds create?",["ويندوز","لينكس","ماك أو إس","أندرويد"],["Windows","Linux","macOS","Android"],1],
  ["tec13","technology","medium","كم عدد ألوان شعار غوغل؟","How many colors are in the Google logo?",["3","4","5","6"],["3","4","5","6"],1],
  ["tec14","technology","medium","ماذا يرمز اختصار GPS؟","What does GPS stand for?",["نظام تحديد المواقع العالمي","نظام المعالجة العامة","خدمة الهاتف العالمية","نظام الصور العالمي"],["Global Positioning System","General Processing System","Global Phone Service","Global Picture System"],0],
  ["tec15","technology","medium","أي شركة طورت نظام أندرويد أصلاً؟","Which company originally developed Android?",["غوغل","أندرويد إنك","سامسونغ","نوكيا"],["Google","Android Inc.","Samsung","Nokia"],1],
  ["tec16","technology","hard","في أي عام تأسست شركة غوغل؟","In which year was Google founded?",["1996","1998","2000","2004"],["1996","1998","2000","2004"],1],
  ["tec17","technology","hard","ما اسم أول حاسوب إلكتروني عام الغرض؟","What was the first general-purpose electronic computer?",["إينياك","يونيفاك","ألتير","كومودور"],["ENIAC","UNIVAC","Altair","Commodore"],0],
  ["tec18","technology","hard","كم عدد عناوين IPv4 الممكنة تقريباً؟","About how many IPv4 addresses exist?",["4 ملايين","4 مليارات","400 مليون","40 مليار"],["4 million","4 billion","400 million","40 billion"],1],
  ["tec19","technology","hard","من وضع مفهوم آلة تورينغ؟","Who proposed the Turing machine?",["جون فون نيومان","آلان تورينغ","كلود شانون","تشارلز باباج"],["John von Neumann","Alan Turing","Claude Shannon","Charles Babbage"],1],
  ["tec20","technology","hard","ما لغة البرمجة التي تعمل أصلاً داخل متصفحات الويب؟","Which language runs natively in web browsers?",["بايثون","جافا سكريبت","جافا","سي شارب"],["Python","JavaScript","Java","C#"],1],
  // ---- math ----
  ["mat01","math","easy","ما الجذر التربيعي للعدد 144؟","What is the square root of 144?",["11","12","14","16"],["11","12","14","16"],1],
  ["mat02","math","easy","كم يساوي 15٪ من 200؟","What is 15% of 200?",["20","25","30","35"],["20","25","30","35"],2],
  ["mat03","math","easy","كم عدد أضلاع الشكل السداسي؟","How many sides does a hexagon have?",["5","6","7","8"],["5","6","7","8"],1],
  ["mat04","math","easy","ما أصغر عدد أولي؟","What is the smallest prime number?",["1","2","3","5"],["1","2","3","5"],1],
  ["mat05","math","easy","كم دقيقة في ساعتين ونصف؟","How many minutes are in 2.5 hours?",["120","140","150","160"],["120","140","150","160"],2],
  ["mat06","math","easy","ما مجموع زوايا المثلث؟","What is the sum of a triangle's angles?",["90°","180°","270°","360°"],["90°","180°","270°","360°"],1],
  ["mat07","math","easy","كم يساوي 7 × 8؟","What is 7 × 8?",["54","56","64","48"],["54","56","64","48"],1],
  ["mat08","math","medium","ما العدد التالي في المتتالية: 2، 6، 12، 20، ؟","What is next: 2, 6, 12, 20, ?",["28","30","32","36"],["28","30","32","36"],1],
  ["mat09","math","medium","إذا كان سعر قميص 80 وخصم 25٪، فكم تدفع؟","A shirt costs 80 with 25% off. What do you pay?",["55","60","65","70"],["55","60","65","70"],1],
  ["mat10","math","medium","ما قيمة π تقريباً؟","What is π approximately?",["3.14","2.71","1.61","3.41"],["3.14","2.71","1.61","3.41"],0],
  ["mat11","math","medium","كم عدد أوجه المكعب؟","How many faces does a cube have?",["4","6","8","12"],["4","6","8","12"],1],
  ["mat12","math","medium","ما ناتج 2 أس 10؟","What is 2 to the power of 10?",["512","1024","2048","100"],["512","1024","2048","100"],1],
  ["mat13","math","medium","إذا قسمت 100 على نصف، فكم الناتج؟","What is 100 divided by one half?",["50","100","200","25"],["50","100","200","25"],2],
  ["mat14","math","medium","ما مجموع الأعداد من 1 إلى 10؟","What is the sum of numbers 1 to 10?",["45","55","65","50"],["45","55","65","50"],1],
  ["mat15","math","medium","كم درجة في الزاوية القائمة؟","How many degrees in a right angle?",["45°","90°","180°","60°"],["45°","90°","180°","60°"],1],
  ["mat16","math","hard","ما العدد الأولي الذي يلي 97؟","What is the next prime after 97?",["99","101","103","107"],["99","101","103","107"],1],
  ["mat17","math","hard","إذا كان محيط مربع 36، فكم مساحته؟","A square has perimeter 36. What is its area?",["72","81","108","1296"],["72","81","108","1296"],1],
  ["mat18","math","hard","ما ناتج 0.1 + 0.2 بدقة رياضية؟","What is 0.1 + 0.2 exactly in math?",["0.3","0.21","0.12","3"],["0.3","0.21","0.12","3"],0],
  ["mat19","math","hard","كم عدد طرق ترتيب 4 كتب مختلفة على رف؟","In how many ways can 4 different books be arranged?",["12","24","16","8"],["12","24","16","8"],1],
  ["mat20","math","hard","ما قيمة الجذر التكعيبي للعدد 27؟","What is the cube root of 27?",["3","9","6","27"],["3","9","6","27"],0],
  // ---- food ----
  ["foo01","food","easy","من أي بلد نشأ السوشي؟","From which country does sushi come?",["الصين","اليابان","كوريا","تايلاند"],["China","Japan","Korea","Thailand"],1],
  ["foo02","food","easy","ما المكون الرئيسي في الحمص؟","What is the main ingredient in hummus?",["العدس","الحمص","الفول","البازلاء"],["Lentils","Chickpeas","Fava beans","Peas"],1],
  ["foo03","food","easy","أي فاكهة تلقب بملك الفواكه في جنوب شرق آسيا؟","Which fruit is called the king of fruits in Southeast Asia?",["المانجو","الدوريان","الأناناس","الليتشي"],["Mango","Durian","Pineapple","Lychee"],1],
  ["foo04","food","easy","ما المشروب المصنوع من حبوب محمصة مطحونة؟","Which drink is made from roasted ground beans?",["الشاي","القهوة","الكاكاو","العصير"],["Tea","Coffee","Cocoa","Juice"],1],
  ["foo05","food","easy","من أي بلد نشأت البيتزا؟","From which country does pizza come?",["فرنسا","إيطاليا","إسبانيا","اليونان"],["France","Italy","Spain","Greece"],1],
  ["foo06","food","easy","ما الخضار الأساسي في طبق المسقعة؟","What is the main vegetable in moussaka?",["البطاطس","الباذنجان","الكوسا","الجزر"],["Potato","Eggplant","Zucchini","Carrot"],1],
  ["foo07","food","easy","أي مكسرات تستخدم في صنع المارزيبان؟","Which nut is used to make marzipan?",["الجوز","اللوز","الفستق","البندق"],["Walnut","Almond","Pistachio","Hazelnut"],1],
  ["foo08","food","medium","ما أغلى توابل العالم من حيث الوزن؟","What is the world's most expensive spice by weight?",["الفانيليا","الزعفران","الهيل","القرفة"],["Vanilla","Saffron","Cardamom","Cinnamon"],1],
  ["foo09","food","medium","من أي نبات يستخرج السكر الأبيض عادة غير القصب؟","Besides cane, from which plant is white sugar made?",["الذرة","البنجر","القمح","الأرز"],["Corn","Sugar beet","Wheat","Rice"],1],
  ["foo10","food","medium","ما الطبق الوطني الشهير في السعودية من الأرز واللحم؟","What is Saudi Arabia's famous rice-and-meat dish?",["المنسف","الكبسة","المندي","الهريس"],["Mansaf","Kabsa","Mandi","Harees"],1],
  ["foo11","food","medium","أي جبن يستخدم تقليدياً على البيتزا؟","Which cheese is traditionally used on pizza?",["الشيدر","الموزاريلا","البارميزان","الفيتا"],["Cheddar","Mozzarella","Parmesan","Feta"],1],
  ["foo12","food","medium","ما الفاكهة التي تحتوي بذورها على سطحها الخارجي؟","Which fruit has its seeds on the outside?",["التوت","الفراولة","الكيوي","التين"],["Blueberry","Strawberry","Kiwi","Fig"],1],
  ["foo13","food","medium","من أي بلد نشأ طبق الكيمتشي؟","From which country does kimchi come?",["اليابان","كوريا","الصين","فيتنام"],["Japan","Korea","China","Vietnam"],1],
  ["foo14","food","medium","ما المكون الذي يعطي الكاري لونه الأصفر؟","What gives curry its yellow color?",["الزنجبيل","الكركم","الفلفل","الكمون"],["Ginger","Turmeric","Pepper","Cumin"],1],
  ["foo15","food","medium","أي دولة أكبر منتج للقهوة في العالم؟","Which country is the largest coffee producer?",["كولومبيا","البرازيل","فيتنام","إثيوبيا"],["Colombia","Brazil","Vietnam","Ethiopia"],1],
  ["foo16","food","hard","ما اسم الفطر الذي يعد من أغلى الأطعمة في العالم؟","Which fungus is among the world's priciest foods?",["الشيتاكي","الكمأة","البورتوبيلو","المحار"],["Shiitake","Truffle","Portobello","Oyster mushroom"],1],
  ["foo17","food","hard","من أي بلد نشأ طبق الباييلا؟","From which country does paella come?",["البرتغال","إسبانيا","المكسيك","الأرجنتين"],["Portugal","Spain","Mexico","Argentina"],1],
  ["foo18","food","hard","ما الحبوب الأساسية في طبق الكسكس؟","What grain is couscous made from?",["الأرز","القمح","الشعير","الذرة"],["Rice","Wheat","Barley","Corn"],1],
  ["foo19","food","hard","أي فيتامين ينتجه الجسم عند التعرض للشمس؟","Which vitamin does the body make from sunlight?",["فيتامين ج","فيتامين د","فيتامين ب12","فيتامين أ"],["Vitamin C","Vitamin D","Vitamin B12","Vitamin A"],1],
  ["foo20","food","hard","ما أقدم مشروب مخمر معروف في التاريخ؟","What is the oldest known fermented drink?",["النبيذ","البيرة","الميد","الساكي"],["Wine","Beer","Mead","Sake"],1],
  // ---- culture ----
  ["cul01","culture","easy","ما عملة اليابان؟","What is the currency of Japan?",["الوون","اليوان","الين","الروبية"],["Won","Yuan","Yen","Rupee"],2],
  ["cul02","culture","easy","ما عملة بريطانيا؟","What is the currency of the UK?",["اليورو","الدولار","الجنيه الإسترليني","الفرنك"],["Euro","Dollar","Pound sterling","Franc"],2],
  ["cul03","culture","easy","ما اللغة الرسمية في البرازيل؟","What is the official language of Brazil?",["الإسبانية","البرتغالية","الفرنسية","الإنجليزية"],["Spanish","Portuguese","French","English"],1],
  ["cul04","culture","easy","كم عدد قارات العالم؟","How many continents are there?",["5","6","7","8"],["5","6","7","8"],2],
  ["cul05","culture","easy","ما اللغة الأكثر تحدثاً في العالم من حيث الناطقين الأصليين؟","Which language has the most native speakers?",["الإنجليزية","الماندرين","الإسبانية","الهندية"],["English","Mandarin","Spanish","Hindi"],1],
  ["cul06","culture","easy","في أي مدينة يقع برج خليفة؟","In which city is Burj Khalifa?",["الرياض","دبي","الدوحة","أبوظبي"],["Riyadh","Dubai","Doha","Abu Dhabi"],1],
  ["cul07","culture","easy","ما أطول برج في العالم؟","What is the tallest building in the world?",["برج شنغهاي","برج خليفة","برج الميل","برج طوكيو"],["Shanghai Tower","Burj Khalifa","Mile Tower","Tokyo Skytree"],1],
  ["cul08","culture","medium","كم عدد الدول الأعضاء في الأمم المتحدة تقريباً؟","About how many member states does the UN have?",["150","193","210","120"],["150","193","210","120"],1],
  ["cul09","culture","medium","ما اللغة الرسمية في إيران؟","What is the official language of Iran?",["العربية","الفارسية","الأردية","التركية"],["Arabic","Persian","Urdu","Turkish"],1],
  ["cul10","culture","medium","أي دولة لديها أكبر عدد سكان في العالم حالياً؟","Which country currently has the largest population?",["الصين","الهند","أمريكا","إندونيسيا"],["China","India","USA","Indonesia"],1],
  ["cul11","culture","medium","ما عملة سويسرا؟","What is the currency of Switzerland?",["اليورو","الفرنك السويسري","الكرونة","الجنيه"],["Euro","Swiss franc","Krona","Pound"],1],
  ["cul12","culture","medium","في أي بلد تقع مدينة البتراء الأثرية؟","In which country is the ancient city of Petra?",["مصر","الأردن","سوريا","العراق"],["Egypt","Jordan","Syria","Iraq"],1],
  ["cul13","culture","medium","كم عدد حروف الأبجدية العربية؟","How many letters are in the Arabic alphabet?",["26","28","30","32"],["26","28","30","32"],1],
  ["cul14","culture","medium","ما أقدم مدينة مأهولة باستمرار في العالم غالباً؟","Which city is often cited as the oldest continuously inhabited?",["دمشق","أريحا","بغداد","القاهرة"],["Damascus","Jericho","Baghdad","Cairo"],1],
  ["cul15","culture","medium","أي لغة تكتب من اليمين إلى اليسار مثل العربية؟","Which language is also written right to left?",["الصينية","العبرية","اليونانية","الروسية"],["Chinese","Hebrew","Greek","Russian"],1],
  ["cul16","culture","hard","كم عدد لغات الأمم المتحدة الرسمية؟","How many official languages does the UN have?",["4","6","8","10"],["4","6","8","10"],1],
  ["cul17","culture","hard","ما الدولة الوحيدة التي علمها ليس مستطيلاً؟","Which country's flag is not rectangular?",["بوتان","نيبال","سويسرا","الفاتيكان"],["Bhutan","Nepal","Switzerland","Vatican City"],1],
  ["cul18","culture","hard","في أي عام افتتح برج خليفة؟","In which year did Burj Khalifa open?",["2008","2010","2012","2015"],["2008","2010","2012","2015"],1],
  ["cul19","culture","hard","ما أصغر قارة في العالم؟","What is the smallest continent?",["أوروبا","أستراليا","أنتاركتيكا","أمريكا الجنوبية"],["Europe","Australia","Antarctica","South America"],1],
  ["cul20","culture","hard","كم عدد المناطق الزمنية في روسيا؟","How many time zones does Russia have?",["9","11","13","7"],["9","11","13","7"],1],
];
// </QUESTION_BANK>

export const QUESTION_BANK: Question[] = BANK_TUPLES.map(
  ([id, category, difficulty, ar, en, optionsAr, optionsEn, correct]) => ({
    id,
    category,
    difficulty,
    ar,
    en,
    optionsAr,
    optionsEn,
    correct,
  }),
);

// ---- seeded randomness (self-contained: this file is copied to the server) ----

function hashSeed(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function rng(seedKey: string): () => number {
  let a = hashSeed(seedKey);
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffle<T>(arr: T[], rand: () => number): T[] {
  const out = [...arr];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    const tmp = out[i] as T;
    out[i] = out[j] as T;
    out[j] = tmp;
  }
  return out;
}

/** Copy of a question with its options shuffled (correct index remapped). */
export function shuffleOptions(q: Question, seedKey: string): Question {
  const order = shuffle([0, 1, 2, 3], rng(seedKey));
  return {
    ...q,
    optionsAr: order.map((i) => q.optionsAr[i] as string),
    optionsEn: order.map((i) => q.optionsEn[i] as string),
    correct: order.indexOf(q.correct),
  };
}

/**
 * Pick 5 fallback questions: 2 easy + 2 medium + 1 hard, distinct
 * categories where possible, avoiding every id in `seenIds` (oldest seen
 * are relaxed first only when the unseen pool runs low). Deterministic
 * for a given seed + seen list.
 */
export function pickBankQuestions(seed: string, seenIds: string[] = []): Question[] {
  let pool = QUESTION_BANK.filter((q) => !seenIds.includes(q.id));
  if (pool.length < 8) {
    const recent = new Set(seenIds.slice(-40));
    pool = QUESTION_BANK.filter((q) => !recent.has(q.id));
  }
  if (pool.length < 5) pool = [...QUESTION_BANK];
  const rand = rng(`bank-pick:${seed}`);
  const shuffled = shuffle(pool, rand);
  const quotas: Difficulty[] = ["easy", "easy", "medium", "medium", "hard"];
  const picked: Question[] = [];
  const usedCats = new Set<Category>();
  for (const diff of quotas) {
    const pick =
      shuffled.find((q) => !picked.includes(q) && q.difficulty === diff && !usedCats.has(q.category)) ??
      shuffled.find((q) => !picked.includes(q) && q.difficulty === diff) ??
      shuffled.find((q) => !picked.includes(q) && !usedCats.has(q.category)) ??
      shuffled.find((q) => !picked.includes(q));
    if (pick) {
      picked.push(pick);
      usedCats.add(pick.category);
    }
  }
  return shuffle(picked, rand).map((q) => shuffleOptions(q, `bank-opts:${seed}:${q.id}`));
}

// ---- per-player seen tracking (client only; no-ops on the server) ----

const SEEN_KEY = "yp_games_seen_questions_v1";
const SEEN_CAP = 400;

type SeenStorage = {
  getItem: (key: string) => string | null;
  setItem: (key: string, value: string) => void;
};

function seenStorage(): SeenStorage | null {
  try {
    return (globalThis as { localStorage?: SeenStorage }).localStorage ?? null;
  } catch {
    return null;
  }
}

export function loadSeenIds(): string[] {
  try {
    const raw = seenStorage()?.getItem(SEEN_KEY);
    if (raw) {
      const arr = JSON.parse(raw) as unknown;
      if (Array.isArray(arr)) return arr.filter((x): x is string => typeof x === "string");
    }
  } catch {
    /* storage unavailable (server copy) */
  }
  return [];
}

export function recordSeenIds(ids: string[]): void {
  try {
    const next = loadSeenIds().filter((id) => !ids.includes(id));
    next.push(...ids);
    seenStorage()?.setItem(SEEN_KEY, JSON.stringify(next.slice(-SEEN_CAP)));
  } catch {
    /* ignore */
  }
}

/** Seen bank ids to send the server so fallback picks avoid repeats. */
export function seenBankIds(): string[] {
  const bankIds = new Set(QUESTION_BANK.map((q) => q.id));
  return loadSeenIds()
    .filter((id) => bankIds.has(id))
    .slice(-250);
}
