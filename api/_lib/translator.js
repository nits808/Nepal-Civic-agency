// ═══════════════════════════════════════════════════════════════
// Nepal Civic Agency — Dynamic EN -> NE Translator & Cache Guard
// - Canonical SHA-256 source_hash invalidation
// - Cache-poisoning guard (DB rows ignore client text; transient IDs never persisted)
// - Deterministic civic lexicon + Devanagari digits + Latin-to-Devanagari transliteration
// ═══════════════════════════════════════════════════════════════

import crypto from 'crypto';
import { ensureTranslationSchema } from './turso.js';
import * as defaultAiClient from './aiClient.js';

export const CATEGORY_NE = {
  all: 'सबै',
  overview: 'समग्र',
  disaster: 'विपद्',
  health: 'स्वास्थ्य',
  economy: 'अर्थतन्त्र',
  politics: 'राजनीति',
  infrastructure: 'पूर्वाधार',
  sports: 'खेलकुद',
  tourism: 'पर्यटन',
  environment: 'वातावरण',
  law: 'कानुन र न्याय',
  education: 'शिक्षा',
  technology: 'प्रविधि',
  international: 'अन्तर्राष्ट्रिय',
};

export const PROVINCE_NE = {
  'Province No. 1': 'कोशी प्रदेश',
  'Koshi': 'कोशी प्रदेश',
  'Koshi Province': 'कोशी प्रदेश',
  'Madhesh': 'मधेश प्रदेश',
  'Madhesh Province': 'मधेश प्रदेश',
  'Bagmati': 'बागमती प्रदेश',
  'Bagmati Province': 'बागमती प्रदेश',
  'Gandaki': 'गण्डकी प्रदेश',
  'Gandaki Province': 'गण्डकी प्रदेश',
  'Lumbini': 'लुम्बिनी प्रदेश',
  'Lumbini Province': 'लुम्बिनी प्रदेश',
  'Karnali': 'कर्णाली प्रदेश',
  'Karnali Province': 'कर्णाली प्रदेश',
  'Sudurpashchim': 'सुदूरपश्चिम प्रदेश',
  'Sudurpashchim Province': 'सुदूरपश्चिम प्रदेश',
  'National': 'राष्ट्रिय',
  'International': 'अन्तर्राष्ट्रिय',
};

export const DISTRICT_NE = {
  // Koshi (14)
  Taplejung: 'ताप्लेजुङ',
  Panchthar: 'पाँचथर',
  Ilam: 'इलाम',
  Jhapa: 'झापा',
  Morang: 'मोरङ',
  Sunsari: 'सुनसरी',
  Dhankuta: 'धनकुटा',
  Terhathum: 'तेह्रथुम',
  Sankhuwasabha: 'संखुवासभा',
  Solukhumbu: 'सोलुखुम्बु',
  Bhojpur: 'भोजपुर',
  Okhaldhunga: 'ओखलढुङ्गा',
  Khotang: 'खोटाङ',
  Udayapur: 'उदयपुर',
  // Madhesh (8)
  Saptari: 'सप्तरी',
  Siraha: 'सिराहा',
  Dhanusha: 'धनुषा',
  Mahottari: 'महोत्तरी',
  Sarlahi: 'सर्लाही',
  Rautahat: 'रौतहट',
  Bara: 'बारा',
  Parsa: 'पर्सा',
  // Bagmati (13)
  Sindhuli: 'सिन्धुली',
  Ramechhap: 'रामेछाप',
  Dolakha: 'दोलखा',
  Sindhupalchok: 'सिन्धुपाल्चोक',
  Kavrepalanchok: 'काभ्रेपलाञ्चोक',
  Lalitpur: 'ललितपुर',
  Bhaktapur: 'भक्तपुर',
  Kathmandu: 'काठमाडौँ',
  Nuwakot: 'नुवाकोट',
  Rasuwa: 'रसुवा',
  Dhading: 'धादिङ',
  Makwanpur: 'मकवानपुर',
  Chitwan: 'चितवन',
  // Gandaki (11)
  Gorkha: 'गोरखा',
  Manang: 'मनाङ',
  Mustang: 'मुस्ताङ',
  Myagdi: 'म्याग्दी',
  Kaski: 'कास्की',
  Lamjung: 'लमजुङ',
  Tanahun: 'तनहुँ',
  Nawalpur: 'नवलपुर',
  Syangja: 'स्याङ्जा',
  Parbat: 'पर्वत',
  Baglung: 'बागलुङ',
  // Lumbini (12)
  Gulmi: 'गुल्मी',
  Palpa: 'पाल्पा',
  Arghakhanchi: 'अर्घाखाँची',
  Kapilvastu: 'कपिलवस्तु',
  Rupandehi: 'रुपन्देही',
  Nawalparasi: 'नवलपरासी',
  Pyuthan: 'प्यूठान',
  Rolpa: 'रोल्पा',
  'Rukum East': 'पूर्वी रुकुम',
  Dang: 'दाङ',
  Banke: 'बाँके',
  Bardiya: 'बर्दिया',
  // Karnali (10)
  Dolpa: 'डोल्पा',
  Mugu: 'मुगु',
  Humla: 'हुम्ला',
  Jumla: 'जुम्ला',
  Kalikot: 'कालिकोट',
  Dailekh: 'दैलेख',
  Jajarkot: 'जाजरकोट',
  'Rukum West': 'पश्चिम रुकुम',
  Salyan: 'सल्यान',
  Surkhet: 'सुर्खेत',
  // Sudurpashchim (9)
  Kailali: 'कैलाली',
  Achham: 'अछाम',
  Doti: 'डोटी',
  Bajhang: 'बझाङ',
  Bajura: 'बाजुरा',
  Kanchanpur: 'कञ्चनपुर',
  Dadeldhura: 'डडेल्धुरा',
  Baitadi: 'बैतडी',
  Darchula: 'दार्चुला',
};

export const SOURCE_NE = {
  'Nepal Television (NTV)': 'नेपाल टेलिभिजन (एनटीभी)',
  'Kantipur TV HD': 'कान्तिपुर टिभी एचडी',
  'News24 Nepal': 'न्युज२४ नेपाल',
  'AP1HD': 'एपी१ एचडी',
  'Avenues Khabar': 'एभिन्यूज खबर',
  'Himalaya TV': 'हिमालय टिभी',
  'The Kathmandu Post': 'द काठमाडौँ पोस्ट',
  'The Himalayan Times': 'द हिमालयन टाइम्स',
  'My Republica': 'माई रिपब्लिका',
  'Nepali Times': 'नेपाली टाइम्स',
  'The Record Nepal': 'द रेकर्ड नेपाल',
  'The Annapurna Express': 'द अन्नपूर्ण एक्सप्रेस',
  'Khabarhub English': 'खबरहब अंग्रेजी',
  'Nepal Live Today': 'नेपाल लाइभ टुडे',
  'Online Khabar': 'अनलाइन खबर',
  'Setopati': 'सेतोपाटी',
  'Ratopati': 'रातोपाटी',
  'Kantipur Daily (eKantipur)': 'कान्तिपुर दैनिक (ईकान्तिपुर)',
  'Nagarik News': 'नागरिक न्युज',
  'Lokaantar': 'लोकान्तर',
  'Ujyaalo Online': 'उज्यालो अनलाइन',
  'Baahrakhari': 'बाह्रखरी',
  'Nepal News': 'नेपाल न्युज',
  'Nepal Press': 'नेपाल प्रेस',
  'DeshSanchar': 'देशसञ्चार',
  'Business Age Nepal': 'बिजनेस एज नेपाल',
  'Bizmandu': 'बिजमाण्डू',
  'Karobar Daily': 'कारोबार दैनिक',
  'New Business Age': 'न्यु बिजनेस एज',
  'Kalika TV (Pokhara)': 'कालिका टिभी (पोखरा)',
  'Gorkhapatra Daily': 'गोरखापत्र दैनिक',
  'RSS National News Agency': 'राष्ट्रिय समाचार समिति (रासस)',
  'Disaster Alerts (NDRRMA)': 'विपद् सूचना (एनडीआरआरएमए)',
  'PPMO Gov Tenders': 'सार्वजनिक खरिद अनुगमन कार्यालय',
  'Nepal Police Updates': 'नेपाल प्रहरी अद्यावधिक',
  'CIAA Anti-Corruption': 'अख्तियार दुरुपयोग अनुसन्धान आयोग',
  'Ministry of Health': 'स्वास्थ्य मन्त्रालय',
  'Infrastructure (DoR)': 'सडक विभाग (पूर्वाधार)',
  'Election Commission': 'निर्वाचन आयोग',
  'Urban Development (MoUD)': 'सहरी विकास मन्त्रालय',
  'Nepal Rastra Bank': 'नेपाल राष्ट्र बैंक',
  'Public Service Com.': 'लोक सेवा आयोग',
  'Weather (DHM)': 'मौसम विज्ञान विभाग',
  'BBC Nepali': 'बीबीसी नेपाली',
  'Al Jazeera Asia': 'अल जजिरा एसिया',
  'BBC World News': 'बीबीसी विश्व समाचार',
  'ReliefWeb Nepal': 'रिलिफवेब नेपाल',
  'UNDP Nepal': 'युएनडीपी नेपाल',
};

const EXTRA_CIVIC_DICT = {
  // Multi-word civic & media phrases
  'read full coverage on': 'मा विस्तृत समाचार पढ्नुहोस्',
  'prime minister': 'प्रधानमन्त्री',
  'deputy prime minister': 'उपप्रधानमन्त्री',
  'chief minister': 'मुख्यमन्त्री',
  'finance minister': 'अर्थमन्त्री',
  'home minister': 'गृहमन्त्री',
  'foreign minister': 'परराष्ट्रमन्त्री',
  'health minister': 'स्वास्थ्यमन्त्री',
  'education minister': 'शिक्षामन्त्री',
  'supreme court': 'सर्वोच्च अदालत',
  'high court': 'उच्च अदालत',
  'district court': 'जिल्ला अदालत',
  'house of representatives': 'प्रतिनिधिसभा',
  'national assembly': 'राष्ट्रिय सभा',
  'council of ministers': 'मन्त्रिपरिषद्',
  'ministry of finance': 'अर्थ मन्त्रालय',
  'ministry of home affairs': 'गृह मन्त्रालय',
  'ministry of foreign affairs': 'परराष्ट्र मन्त्रालय',
  'ministry of education': 'शिक्षा मन्त्रालय',
  'ministry of energy': 'ऊर्जा मन्त्रालय',
  'ministry of agriculture': 'कृषि मन्त्रालय',
  'ministry of physical infrastructure': 'भौतिक पूर्वाधार मन्त्रालय',
  'tribhuvan international airport': 'त्रिभुवन अन्तर्राष्ट्रिय विमानस्थल',
  'pokhara international airport': 'पोखरा अन्तर्राष्ट्रिय विमानस्थल',
  'gautam buddha international airport': 'गौतम बुद्ध अन्तर्राष्ट्रिय विमानस्थल',
  'tribhuvan university': 'त्रिभुवन विश्वविद्यालय',
  'kathmandu valley': 'काठमाडौँ उपत्यका',
  'singha durbar': 'सिंहदरबार',
  'nepali army': 'नेपाली सेना',
  'armed police force': 'सशस्त्र प्रहरी बल',
  'nepal police': 'नेपाल प्रहरी',
  'fiscal year': 'आर्थिक वर्ष',
  'monetary policy': 'मौद्रिक नीति',
  'economic growth': 'आर्थिक वृद्धि',
  'interest rate': 'ब्याजदर',
  'stock market': 'सेयर बजार',
  'foreign exchange': 'विदेशी मुद्रा',
  'climate change': 'जलवायु परिवर्तन',
  'air quality': 'वायु गुणस्तर',
  'national park': 'राष्ट्रिय निकुञ्ज',
  'human rights': 'मानव अधिकार',
  'press release': 'प्रेस विज्ञप्ति',
  'world bank': 'विश्व बैंक',
  'asian development bank': 'एसियाली विकास बैंक',
  'united nations': 'संयुक्त राष्ट्रसंघ',
  'rural municipality': 'गाउँपालिका',
  'metropolitan city': 'महानगरपालिका',
  'sub-metropolitan': 'उपमहानगरपालिका',
  'hydropower project': 'जलविद्युत् आयोजना',
  'upper tamakoshi': 'माथिल्लो तामाकोशी',
  'melamchi water': 'मेलम्ची खानेपानी',
  'prithvi highway': 'पृथ्वी राजमार्ग',
  'mahendra highway': 'महेन्द्र राजमार्ग',
  'fast track': 'द्रुतमार्ग',
  'mount everest': 'सगरमाथा',
  'base camp': 'आधार शिविर',
  'just now': 'भर्खरै',
  'read more': 'थप पढ्नुहोस्',
  // Cities / Places
  'pokhara': 'पोखरा',
  'biratnagar': 'विराटनगर',
  'bharatpur': 'भरतपुर',
  'janakpur': 'जनकपुर',
  'nepalgunj': 'नेपालगञ्ज',
  'birgunj': 'वीरगञ्ज',
  'butwal': 'बुटवल',
  'hetauda': 'हेटौँडा',
  'dhangadhi': 'धनगढी',
  'itahari': 'इटहरी',
  'dharan': 'धरान',
  'bhairahawa': 'भैरहवा',
  'damak': 'दमक',
  'birtamod': 'बिर्तामोड',
  'patan': 'पाटन',
  'kirtipur': 'कीर्तिपुर',
  'baluwatar': 'बालुवाटार',
  'baneshwor': 'बानेश्वर',
  'everest': 'सगरमाथा',
  'himalayas': 'हिमालय',
  'himalayan': 'हिमाली',
  'terai': 'तराई',
  // Civic / News Nouns & Verbs
  'nepal': 'नेपाल',
  'nepali': 'नेपाली',
  'nepalese': 'नेपाली',
  'kathmandu': 'काठमाडौँ',
  'government': 'सरकार',
  'cabinet': 'मन्त्रिपरिषद्',
  'parliament': 'संसद्',
  'president': 'राष्ट्रपति',
  'minister': 'मन्त्री',
  'ministry': 'मन्त्रालय',
  'election': 'निर्वाचन',
  'elections': 'निर्वाचन',
  'vote': 'मतदान',
  'voter': 'मतदाता',
  'voters': 'मतदाताहरू',
  'party': 'दल',
  'coalition': 'गठबन्धन',
  'opposition': 'विपक्ष',
  'constitution': 'संविधान',
  'bill': 'विधेयक',
  'law': 'कानुन',
  'court': 'अदालत',
  'judge': 'न्यायाधीश',
  'verdict': 'फैसला',
  'police': 'प्रहरी',
  'arrest': 'पक्राउ',
  'arrested': 'पक्राउ',
  'crime': 'अपराध',
  'corruption': 'भ्रष्टाचार',
  'investigation': 'अनुसन्धान',
  'ciaa': 'अख्तियार',
  'earthquake': 'भूकम्प',
  'aftershock': 'पराकम्प',
  'flood': 'बाढी',
  'floods': 'बाढी',
  'flooding': 'डुबान',
  'landslide': 'पहिरो',
  'landslides': 'पहिरो',
  'disaster': 'विपद्',
  'fire': 'आगलागी',
  'accident': 'दुर्घटना',
  'rescue': 'उद्धार',
  'relief': 'राहत',
  'emergency': 'आपत्कालीन',
  'killed': 'मृत्यु',
  'death': 'मृत्यु',
  'deaths': 'मृत्यु',
  'injured': 'घाइते',
  'missing': 'बेपत्ता',
  'damage': 'क्षति',
  'warning': 'चेतावनी',
  'monsoon': 'मनसुन',
  'rainfall': 'वर्षा',
  'weather': 'मौसम',
  'economy': 'अर्थतन्त्र',
  'economic': 'आर्थिक',
  'budget': 'बजेट',
  'inflation': 'मुद्रास्फीति',
  'remittance': 'विप्रेषण',
  'trade': 'व्यापार',
  'export': 'निर्यात',
  'import': 'आयात',
  'tax': 'कर',
  'revenue': 'राजस्व',
  'investment': 'लगानी',
  'bank': 'बैंक',
  'banking': 'बैंकिङ',
  'loan': 'ऋण',
  'rupee': 'रुपैयाँ',
  'rupees': 'रुपैयाँ',
  'market': 'बजार',
  'price': 'मूल्य',
  'gold': 'सुन',
  'nrb': 'नेपाल राष्ट्र बैंक',
  'gdp': 'जीडीपी',
  'health': 'स्वास्थ्य',
  'hospital': 'अस्पताल',
  'doctor': 'चिकित्सक',
  'doctors': 'चिकित्सकहरू',
  'patient': 'बिरामी',
  'patients': 'बिरामीहरू',
  'disease': 'रोग',
  'dengue': 'डेङ्गु',
  'vaccine': 'खोप',
  'medical': 'चिकित्सा',
  'medicine': 'औषधि',
  'education': 'शिक्षा',
  'school': 'विद्यालय',
  'schools': 'विद्यालयहरू',
  'university': 'विश्वविद्यालय',
  'student': 'विद्यार्थी',
  'students': 'विद्यार्थीहरू',
  'teacher': 'शिक्षक',
  'teachers': 'शिक्षकहरू',
  'exam': 'परीक्षा',
  'infrastructure': 'पूर्वाधार',
  'road': 'सडक',
  'roads': 'सडकहरू',
  'bridge': 'पुल',
  'highway': 'राजमार्ग',
  'airport': 'विमानस्थल',
  'railway': 'रेलमार्ग',
  'hydropower': 'जलविद्युत्',
  'electricity': 'विद्युत्',
  'power': 'विद्युत्',
  'water': 'पानी',
  'drinking': 'खानेपानी',
  'construction': 'निर्माण',
  'project': 'आयोजना',
  'projects': 'आयोजनाहरू',
  'development': 'विकास',
  'tourism': 'पर्यटन',
  'tourist': 'पर्यटक',
  'tourists': 'पर्यटकहरू',
  'trekking': 'पदयात्रा',
  'hotel': 'होटल',
  'heritage': 'सम्पदा',
  'flight': 'उडान',
  'flights': 'उडानहरू',
  'environment': 'वातावरण',
  'pollution': 'प्रदूषण',
  'forest': 'वन',
  'wildlife': 'वन्यजन्तु',
  'river': 'नदी',
  'climate': 'जलवायु',
  'sports': 'खेलकुद',
  'cricket': 'क्रिकेट',
  'football': 'फुटबल',
  'match': 'खेल',
  'tournament': 'प्रतियोगिता',
  'team': 'टोली',
  'player': 'खेलाडी',
  'players': 'खेलाडीहरू',
  'technology': 'प्रविधि',
  'digital': 'डिजिटल',
  'internet': 'इन्टरनेट',
  'telecom': 'दूरसञ्चार',
  'startup': 'स्टार्टअप',
  'international': 'अन्तर्राष्ट्रिय',
  'india': 'भारत',
  'china': 'चीन',
  'usa': 'अमेरिका',
  'us': 'अमेरिका',
  'border': 'सीमा',
  'agreement': 'सम्झौता',
  'treaty': 'सन्धि',
  'diplomacy': 'कूटनीति',
  'embassy': 'दूतावास',
  'province': 'प्रदेश',
  'district': 'जिल्ला',
  'districts': 'जिल्लाहरू',
  'municipality': 'नगरपालिका',
  'ward': 'वडा',
  'village': 'गाउँ',
  'city': 'सहर',
  'capital': 'राजधानी',
  'national': 'राष्ट्रिय',
  'local': 'स्थानीय',
  'federal': 'सङ्घीय',
  'provincial': 'प्रादेशिक',
  'public': 'सार्वजनिक',
  'citizens': 'नागरिकहरू',
  'citizen': 'नागरिक',
  'report': 'प्रतिवेदन',
  'reports': 'प्रतिवेदनहरू',
  'news': 'समाचार',
  'update': 'अद्यावधिक',
  'updates': 'अद्यावधिकहरू',
  'alert': 'सूचना',
  'alerts': 'सूचनाहरू',
  'today': 'आज',
  'yesterday': 'हिजो',
  'tomorrow': 'भोलि',
  'week': 'साता',
  'month': 'महिना',
  'year': 'वर्ष',
  'years': 'वर्ष',
  'million': 'दश लाख',
  'billion': 'अर्ब',
  'crore': 'करोड',
  'lakh': 'लाख',
  'percent': 'प्रतिशत',
  'recently': 'हालै',
  'recent': 'हालको',
  'latest': 'ताजा',
  'new': 'नयाँ',
  'major': 'प्रमुख',
  'amid': 'बीच',
  'over': 'माथि',
  'under': 'अन्तर्गत',
  'after': 'पछि',
  'before': 'अघि',
  'during': 'क्रममा',
  'between': 'बीच',
  'against': 'विरुद्ध',
  'with': 'सहित',
  'for': 'का लागि',
  'from': 'बाट',
  'into': 'मा',
  'and': 'र',
  'or': 'वा',
  'the': '',
  'a': '',
  'an': '',
  'in': 'मा',
  'on': 'मा',
  'at': 'मा',
  'to': 'मा',
  'of': 'को',
  'by': 'द्वारा',
  'is': 'छ',
  'are': 'छन्',
  'was': 'थियो',
  'were': 'थिए',
  'has': 'छ',
  'have': 'छन्',
  'will': 'हुनेछ',
  'announces': 'घोषणा गरेको छ',
  'announced': 'घोषणा गरियो',
  'launches': 'सुरु गरेको छ',
  'launched': 'सुरु गरियो',
  'approves': 'स्वीकृत गरेको छ',
  'approved': 'स्वीकृत भयो',
  'rises': 'बढेको छ',
  'rose': 'बढ्यो',
  'falls': 'घटेको छ',
  'fell': 'घट्यो',
  'hits': 'पुगेको छ',
  'urges': 'आग्रह गरेको छ',
  'seeks': 'माग गरेको छ',
  'begins': 'सुरु भएको छ',
  'continues': 'जारी छ',
  'issues': 'जारी गरेको छ',
  'issued': 'जारी गरियो',
  'blocks': 'अवरुद्ध गरेको छ',
  'blocked': 'अवरुद्ध भयो',
  'opens': 'खुलेको छ',
  'opened': 'खुला गरियो',
  'january': 'जनवरी',
  'february': 'फेब्रुअरी',
  'march': 'मार्च',
  'april': 'अप्रिल',
  'may': 'मे',
  'june': 'जुन',
  'july': 'जुलाई',
  'august': 'अगस्ट',
  'september': 'सेप्टेम्बर',
  'october': 'अक्टोबर',
  'november': 'नोभेम्बर',
  'december': 'डिसेम्बर',
  'monday': 'सोमबार',
  'tuesday': 'मङ्गलबार',
  'wednesday': 'बुधबार',
  'thursday': 'बिहीबार',
  'friday': 'शुक्रबार',
  'saturday': 'शनिबार',
  'sunday': 'आइतबार',
};

// Build combined dictionary sorted by phrase length descending
const COMBINED_DICT = new Map();
for (const [k, v] of Object.entries(SOURCE_NE)) {
  COMBINED_DICT.set(k.toLowerCase(), v);
}
for (const [k, v] of Object.entries(PROVINCE_NE)) {
  COMBINED_DICT.set(k.toLowerCase(), v);
}
for (const [k, v] of Object.entries(DISTRICT_NE)) {
  COMBINED_DICT.set(k.toLowerCase(), v);
}
for (const [k, v] of Object.entries(CATEGORY_NE)) {
  if (k !== 'all' && k !== 'overview') {
    COMBINED_DICT.set(k.toLowerCase(), v);
  }
}
for (const [k, v] of Object.entries(EXTRA_CIVIC_DICT)) {
  COMBINED_DICT.set(k.toLowerCase(), v);
}

function escapeRegex(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

const DICT_ENTRIES = [...COMBINED_DICT.entries()]
  .filter(([k]) => k.length > 0)
  .sort((a, b) => b[0].length - a[0].length)
  .map(([phrase, ne]) => ({
    phrase,
    ne,
    re: new RegExp(`(?<![A-Za-z0-9])${escapeRegex(phrase)}(?![A-Za-z0-9])`, 'gi'),
  }));

const DEVANAGARI_DIGITS = ['०', '१', '२', '३', '४', '५', '६', '७', '८', '९'];

export function toDevanagariDigits(input) {
  if (input === null || input === undefined) return '';
  return String(input).replace(/[0-9]/g, d => DEVANAGARI_DIGITS[Number(d)]);
}

export function hasLatinLetters(text) {
  return /[A-Za-z]/.test(String(text || ''));
}

export function computeSourceHash(title, description = '') {
  const normTitle = String(title || '').trim();
  const normDesc = String(description || '').trim();
  return crypto.createHash('sha256').update(`${normTitle}\n${normDesc}`).digest('hex');
}

// Phonetic Latin-to-Devanagari transliterator for any residual ASCII letters
const CONSONANT_MAP = [
  ['chh', 'छ'], ['ksh', 'क्ष'], ['gya', 'ज्ञ'], ['sh', 'श'], ['ch', 'च'],
  ['th', 'थ'], ['dh', 'ध'], ['ph', 'फ'], ['bh', 'भ'], ['kh', 'ख'],
  ['gh', 'घ'], ['jh', 'झ'], ['ng', 'ङ'], ['ny', 'ञ'], ['tr', 'त्र'],
  ['qu', 'क्व'],
  ['k', 'क'], ['g', 'ग'], ['c', 'क'], ['j', 'ज'], ['t', 'त'],
  ['d', 'द'], ['n', 'न'], ['p', 'प'], ['f', 'फ'], ['b', 'ब'],
  ['m', 'म'], ['y', 'य'], ['r', 'र'], ['l', 'ल'], ['v', 'भ'],
  ['w', 'व'], ['s', 'स'], ['h', 'ह'], ['z', 'ज'], ['q', 'क'],
  ['x', 'क्स'],
];

const VOWEL_INDEPENDENT = [
  ['aa', 'आ'], ['ee', 'ई'], ['oo', 'ऊ'], ['ai', 'ऐ'], ['au', 'औ'],
  ['ei', 'ए'], ['ou', 'औ'], ['ea', 'ई'], ['ie', 'इ'],
  ['a', 'अ'], ['e', 'ए'], ['i', 'इ'], ['o', 'ओ'], ['u', 'उ'],
];

const VOWEL_MATRA = [
  ['aa', 'ा'], ['ee', 'ी'], ['oo', 'ू'], ['ai', 'ै'], ['au', 'ौ'],
  ['ei', 'े'], ['ou', 'ौ'], ['ea', 'ी'], ['ie', 'ि'],
  ['a', ''], ['e', 'े'], ['i', 'ि'], ['o', 'ो'], ['u', 'ु'],
];

const LETTER_NAMES = {
  a: 'ए', b: 'बी', c: 'सी', d: 'डी', e: 'ई', f: 'एफ', g: 'जी',
  h: 'एच', i: 'आई', j: 'जे', k: 'के', l: 'एल', m: 'एम', n: 'एन',
  o: 'ओ', p: 'पी', q: 'क्यू', r: 'आर', s: 'एस', t: 'टी', u: 'यू',
  v: 'भी', w: 'डब्ल्यू', x: 'एक्स', y: 'वाई', z: 'जेड',
};

export function transliterateLatinWordToDevanagari(word) {
  if (!word || !/[A-Za-z]/.test(word)) return word || '';
  // Short all-caps acronyms (2-5 chars) -> pronounce letter names in Devanagari
  if (/^[A-Z]{2,5}$/.test(word)) {
    return [...word.toLowerCase()].map(ch => LETTER_NAMES[ch] || '').join('');
  }

  const lower = word.toLowerCase();
  let i = 0;
  let out = '';
  let prevWasConsonant = false;

  while (i < lower.length) {
    const rest = lower.slice(i);

    // Check vowel
    const vowelList = prevWasConsonant ? VOWEL_MATRA : VOWEL_INDEPENDENT;
    let matchedVowel = null;
    for (const [pat, rep] of vowelList) {
      if (rest.startsWith(pat)) {
        matchedVowel = [pat, rep];
        break;
      }
    }
    if (matchedVowel) {
      // Special case: trailing silent 'e' on multi-char words
      if (prevWasConsonant && matchedVowel[0] === 'e' && i === lower.length - 1 && lower.length > 2) {
        i += 1;
        prevWasConsonant = false;
        continue;
      }
      out += matchedVowel[1];
      i += matchedVowel[0].length;
      prevWasConsonant = false;
      continue;
    }

    // Check consonant
    let matchedCons = null;
    for (const [pat, rep] of CONSONANT_MAP) {
      if (rest.startsWith(pat)) {
        matchedCons = [pat, rep];
        break;
      }
    }
    if (matchedCons) {
      if (prevWasConsonant) {
        // Check double consonant like 'tt' or 'll'
        if (lower[i] === lower[i - 1]) {
          out += '्' + matchedCons[1];
        } else {
          out += matchedCons[1];
        }
      } else {
        out += matchedCons[1];
      }
      i += matchedCons[0].length;
      prevWasConsonant = true;
      continue;
    }

    // Fallback single char
    out += LETTER_NAMES[lower[i]] || '';
    i += 1;
    prevWasConsonant = false;
  }

  return out;
}

export function translateFallbackEnToNe(text) {
  if (text === null || text === undefined) return '';
  let result = String(text)
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .trim();

  if (!result) return '';

  // Handle English possessives cleanly before lexicon lookup
  result = result.replace(/([A-Za-z0-9]+)['’]s(?![A-Za-z0-9])/gi, '$1 को');

  // 1. Dictionary phrase/word replacement (only if Latin letters present)
  if (hasLatinLetters(result)) {
    for (const { re, ne } of DICT_ENTRIES) {
      result = result.replace(re, ne);
    }
  }

  // 2. Transliterate any remaining Latin words so zero [A-Za-z] remain
  if (hasLatinLetters(result)) {
    result = result.replace(/[A-Za-z]+/g, word => transliterateLatinWordToDevanagari(word));
  }

  // 3. Convert digits to Devanagari and normalize spacing
  result = toDevanagariDigits(result)
    .replace(/\s{2,}/g, ' ')
    .replace(/\s+([,।?!])/g, '$1')
    .trim();

  return result;
}

export function localizeCategoryNe(category) {
  const key = String(category || 'politics').trim().toLowerCase();
  return CATEGORY_NE[key] || translateFallbackEnToNe(category || 'politics');
}

export function localizeProvinceNe(province) {
  const key = String(province || '').trim();
  if (!key) return 'बागमती प्रदेश';
  if (PROVINCE_NE[key]) return PROVINCE_NE[key];
  const lower = key.toLowerCase();
  for (const [k, v] of Object.entries(PROVINCE_NE)) {
    if (k.toLowerCase() === lower) return v;
  }
  return translateFallbackEnToNe(key);
}

export function localizeDistrictNe(district) {
  const key = String(district || '').trim();
  if (!key) return 'काठमाडौँ';
  if (DISTRICT_NE[key]) return DISTRICT_NE[key];
  const lower = key.toLowerCase();
  for (const [k, v] of Object.entries(DISTRICT_NE)) {
    if (k.toLowerCase() === lower) return v;
  }
  return translateFallbackEnToNe(key);
}

export function localizeSourceNe(source) {
  const key = String(source || '').trim();
  if (!key) return 'समाचार स्रोत';
  if (SOURCE_NE[key]) return SOURCE_NE[key];
  const lower = key.toLowerCase();
  for (const [k, v] of Object.entries(SOURCE_NE)) {
    if (k.toLowerCase() === lower) return v;
  }
  return translateFallbackEnToNe(key);
}

export function translateTimeAgoNe(timeAgo) {
  const raw = String(timeAgo || '').trim().toLowerCase();
  if (!raw || raw === 'recently' || raw === 'recent') return 'हालै';
  if (raw === 'just now') return 'भर्खरै';
  const minMatch = raw.match(/^(\d+)\s*m\s*ago$/);
  if (minMatch) return `${toDevanagariDigits(minMatch[1])} मिनेट अघि`;
  const hrMatch = raw.match(/^(\d+)\s*h\s*ago$/);
  if (hrMatch) return `${toDevanagariDigits(hrMatch[1])} घण्टा अघि`;
  const dayMatch = raw.match(/^(\d+)\s*d\s*ago$/);
  if (dayMatch) return `${toDevanagariDigits(dayMatch[1])} दिन अघि`;
  return translateFallbackEnToNe(timeAgo);
}

function sanitizeTranslationText(text) {
  const cleaned = String(text || '').trim();
  if (!cleaned) return '';
  if (hasLatinLetters(cleaned)) {
    return translateFallbackEnToNe(cleaned);
  }
  return toDevanagariDigits(cleaned);
}

async function translateBatchWithAi(items, aiClient, remainingBudgetMs) {
  if (!items.length || !aiClient || !aiClient.isAiConfigured?.()) {
    return { ok: false, map: new Map(), provider: 'local-dictionary' };
  }

  const systemPrompt = [
    'You are a professional Nepali civic newsroom translator.',
    'Translate each article title and description into natural, accurate Nepali in Devanagari script.',
    'Rules:',
    '1. Output ONLY a valid JSON array matching the exact schema: [{"id":"...","title_ne":"...","description_ne":"..."}].',
    '2. Use Devanagari script ONLY and Devanagari numerals (०-९). Do NOT leave any English/Latin words or letters (transliterate proper nouns/acronyms into Devanagari).',
    '3. Keep meaning faithful to the source text; do not invent facts.',
  ].join('\n');

  const payload = items.map(item => ({
    id: item.id,
    title: item.title,
    description: item.description,
  }));

  const res = await aiClient.generateText({
    systemPrompt,
    messages: [{ role: 'user', text: JSON.stringify(payload) }],
    temperature: 0.1,
    maxOutputTokens: 2048,
    jsonMode: true,
    totalBudgetMs: Math.min(remainingBudgetMs, 7500),
    maxAttempts: 2,
  });

  if (!res.ok) {
    return { ok: false, map: new Map(), provider: 'local-dictionary' };
  }

  const extractJsonFn = typeof aiClient?.extractJson === 'function'
    ? aiClient.extractJson
    : defaultAiClient.extractJson;
  const parsed = extractJsonFn(res.text);
  const rows = Array.isArray(parsed)
    ? parsed
    : (Array.isArray(parsed?.translations) ? parsed.translations : null);

  if (!Array.isArray(rows)) {
    return { ok: false, map: new Map(), provider: 'local-dictionary' };
  }

  const expectedIds = new Set(items.map(i => i.id));
  const map = new Map();
  for (const row of rows) {
    if (!row || typeof row.id !== 'string' || !expectedIds.has(row.id)) continue;
    const rawTitle = String(row.title_ne || '').trim();
    if (!rawTitle) continue;
    const title_ne = sanitizeTranslationText(rawTitle);
    const rawDesc = String(row.description_ne || '').trim();
    const description_ne = rawDesc ? sanitizeTranslationText(rawDesc) : '';
    map.set(row.id, { title_ne, description_ne });
  }

  return {
    ok: map.size > 0,
    map,
    provider: res.provider || 'gemini',
  };
}

export async function translateArticlesBatch(
  db,
  articles = [],
  targetLang = 'ne',
  { aiClient = defaultAiClient, totalBudgetMs = 7500 } = {}
) {
  const cleanArticles = (Array.isArray(articles) ? articles : [])
    .filter(a => a && typeof a.id === 'string' && a.id.trim().length > 0)
    .slice(0, 30)
    .map(a => ({
      id: a.id.trim(),
      title: String(a.title || '').trim().slice(0, 300),
      description: String(a.description || '').trim().slice(0, 1200),
    }));

  if (targetLang !== 'ne') {
    const passthrough = {};
    for (const a of cleanArticles) {
      passthrough[a.id] = {
        title_ne: a.title,
        description_ne: a.description,
        provider: 'none',
      };
    }
    return { translations: passthrough, provider: 'none', fallbackUsed: false };
  }

  if (cleanArticles.length === 0) {
    return { translations: {}, provider: 'none', fallbackUsed: false };
  }

  const deadline = Date.now() + Math.min(Math.max(Number(totalBudgetMs) || 7500, 1), 7500);
  const canonicalDbMap = new Map();
  const cachedMap = new Map();

  // ── Cache-Poisoning Guard: verify IDs against DB `articles` ──
  if (db && typeof db.execute === 'function') {
    try {
      await ensureTranslationSchema(db);
      const ids = [...new Set(cleanArticles.map(a => a.id))];
      const ph = ids.map(() => '?').join(', ');

      const dbRes = await db.execute({
        sql: `SELECT id, title, description FROM articles WHERE id IN (${ph})`,
        args: ids,
      });

      for (const row of (dbRes?.rows || [])) {
        const dbTitle = String(row.title || '').trim();
        const dbDesc = String(row.description || '').trim();
        canonicalDbMap.set(row.id, {
          title: dbTitle,
          description: dbDesc,
          sourceHash: computeSourceHash(dbTitle, dbDesc),
        });
      }

      const dbIds = [...canonicalDbMap.keys()];
      if (dbIds.length > 0) {
        const dbPh = dbIds.map(() => '?').join(', ');
        const cacheRes = await db.execute({
          sql: `SELECT article_id, source_hash, title_ne, description_ne, provider FROM article_translations WHERE article_id IN (${dbPh})`,
          args: dbIds,
        });

        for (const row of (cacheRes?.rows || [])) {
          const canonical = canonicalDbMap.get(row.article_id);
          if (
            canonical &&
            row.source_hash === canonical.sourceHash &&
            row.title_ne &&
            !hasLatinLetters(row.title_ne) &&
            (!row.description_ne || !hasLatinLetters(row.description_ne))
          ) {
            cachedMap.set(row.article_id, {
              title_ne: toDevanagariDigits(row.title_ne),
              description_ne: row.description_ne ? toDevanagariDigits(row.description_ne) : '',
              provider: row.provider || 'gemini',
            });
          }
        }
      }
    } catch {
      // Proceed gracefully with in-memory translation if DB query fails
    }
  }

  const translations = {};
  const needTranslation = [];
  let usedProvider = null;
  let fallbackUsed = false;

  for (const reqItem of cleanArticles) {
    const canonical = canonicalDbMap.get(reqItem.id);
    if (cachedMap.has(reqItem.id)) {
      const cached = cachedMap.get(reqItem.id);
      translations[reqItem.id] = cached;
      if (!usedProvider) usedProvider = cached.provider;
      continue;
    }

    // Use server DB text if ID exists in DB; ignore client-supplied text!
    const isTransient = !canonical;
    const title = canonical ? canonical.title : reqItem.title;
    const description = canonical ? canonical.description : reqItem.description;
    const sourceHash = canonical ? canonical.sourceHash : computeSourceHash(title, description);

    if (!hasLatinLetters(title) && !hasLatinLetters(description)) {
      const nativeEntry = {
        title_ne: toDevanagariDigits(title),
        description_ne: toDevanagariDigits(description),
        provider: 'native-ne',
      };
      translations[reqItem.id] = nativeEntry;
      if (!usedProvider) usedProvider = 'native-ne';
      continue;
    }

    needTranslation.push({
      id: reqItem.id,
      title: title.slice(0, 300),
      description: description.slice(0, 1200),
      sourceHash,
      isTransient,
    });
  }

  // Translate uncached items in batches <= 15
  const persistQueue = [];
  const aiConfigured = Boolean(aiClient && aiClient.isAiConfigured?.());

  for (let i = 0; i < needTranslation.length; i += 15) {
    const chunk = needTranslation.slice(i, i + 15);
    const remaining = deadline - Date.now();
    let aiResult = { ok: false, map: new Map(), provider: 'local-dictionary' };

    if (aiConfigured && remaining >= 600) {
      aiResult = await translateBatchWithAi(chunk, aiClient, remaining);
    }

    for (const item of chunk) {
      const aiRow = aiResult.map.get(item.id);
      if (aiRow && aiRow.title_ne && !hasLatinLetters(aiRow.title_ne)) {
        const entry = {
          title_ne: aiRow.title_ne,
          description_ne: aiRow.description_ne || translateFallbackEnToNe(item.description),
          provider: aiResult.provider || 'gemini',
        };
        translations[item.id] = entry;
        usedProvider = entry.provider;

        // Only persist AI-translated canonical DB articles (never transient IDs or local fallbacks)
        if (!item.isTransient && entry.provider !== 'local-dictionary') {
          persistQueue.push({
            article_id: item.id,
            source_hash: item.sourceHash,
            title_ne: entry.title_ne,
            description_ne: entry.description_ne,
            provider: entry.provider,
          });
        }
      } else {
        fallbackUsed = true;
        translations[item.id] = {
          title_ne: translateFallbackEnToNe(item.title),
          description_ne: translateFallbackEnToNe(item.description),
          provider: 'local-dictionary',
        };
        if (!usedProvider) usedProvider = 'local-dictionary';
      }
    }
  }

  // Persist verified AI translations to Turso/SQLite
  if (persistQueue.length > 0 && db && typeof db.execute === 'function') {
    for (const row of persistQueue) {
      try {
        await db.execute({
          sql: `INSERT INTO article_translations (article_id, source_hash, title_ne, description_ne, provider, updated_at)
                VALUES (?, ?, ?, ?, ?, unixepoch())
                ON CONFLICT(article_id) DO UPDATE SET
                  source_hash = excluded.source_hash,
                  title_ne = excluded.title_ne,
                  description_ne = excluded.description_ne,
                  provider = excluded.provider,
                  updated_at = unixepoch()`,
          args: [row.article_id, row.source_hash, row.title_ne, row.description_ne, row.provider],
        });
      } catch {
        // Non-fatal persistence error
      }
    }
  }

  return {
    translations,
    provider: usedProvider || (fallbackUsed ? 'local-dictionary' : 'none'),
    fallbackUsed,
  };
}
