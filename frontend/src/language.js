import i18n from 'i18next';
import {initReactI18next} from 'react-i18next';
const en={overview:'Overview',products:'Compare products',tools:'Financial tools',applications:'My applications',notifications:'Notifications',logout:'Log out',hello:'Hello, {{name}}.',welcome:'Explore financial products and track your applications in one place.',light:'Light mode',dark:'Dark mode',language:'Language'};
const hi={overview:'अवलोकन',products:'उत्पादों की तुलना',tools:'वित्तीय उपकरण',applications:'मेरे आवेदन',notifications:'सूचनाएँ',logout:'लॉग आउट',hello:'नमस्ते, {{name}}।',welcome:'वित्तीय उत्पाद देखें और अपने आवेदनों की स्थिति जानें।',light:'लाइट मोड',dark:'डार्क मोड',language:'भाषा'};
const te={overview:'అవలోకనం',products:'ఉత్పత్తులను పోల్చండి',tools:'ఆర్థిక సాధనాలు',applications:'నా దరఖాస్తులు',notifications:'నోటిఫికేషన్లు',logout:'లాగ్ అవుట్',hello:'నమస్కారం, {{name}}.',welcome:'ఆర్థిక ఉత్పత్తులను పరిశీలించి మీ దరఖాస్తుల స్థితిని తెలుసుకోండి.',light:'లైట్ మోడ్',dark:'డార్క్ మోడ్',language:'భాష'};
i18n.use(initReactI18next).init({resources:{en:{translation:en},hi:{translation:hi},te:{translation:te}},lng:['en','hi','te'].includes(localStorage.getItem('wealthbridge-language'))?localStorage.getItem('wealthbridge-language'):'en',fallbackLng:'en',interpolation:{escapeValue:false}});
export default i18n;
