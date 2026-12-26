export type Lang = 'en' | 'hi' | 'te';

export interface Translations {
  portalTag: string;
  demoEnvNotice: string;
  securityNoticeLink: string;
  navRegistry: string;
  navVerify: string;
  navTimeline: string;
  navOffline: string;
  navRelief: string;
  connectWallet: string;
  heroEyebrow: string;
  heroTitle: string;
  heroSubtitle: string;
  heroOpenRegistry: string;
  heroVerifyProof: string;
  heroForgeBtn: string;
  livePanelTitle: string;
  chainValid: string;
  chainBroken: string;
  sealedRecordsLabel: string;
  verifiedEntriesLabel: string;
  latestRootLabel: string;
  copyLabel: string;
  copiedLabel: string;
  lookupLabel: string;
  lookupHint: string;
  lookupCheck: string;
  storyBadge: string;
  storyHeading: string;
  storySteps: [
    { num: string; title: string; body: string },
    { num: string; title: string; body: string },
    { num: string; title: string; body: string },
  ];
  forgeTitle: string;
  forgeSubtitle: string;
  forgeOriginalLabel: string;
  forgeEditedLabel: string;
  forgeOldHashLabel: string;
  forgeNewHashLabel: string;
  forgeRestoreBtn: string;
  forgeTamperAgainBtn: string;
  forgeCloseBtn: string;
  forgeChainBroken: string;
  forgeChainIntact: string;
  forgeCharsChanged: string;
  // Record form (SealVault)
  formHeading: string;
  formWarning: string;
  formTypeLabel: string;
  formTitleLabel: string;
  formDistrictLabel: string;
  formInitialsLabel: string;
  formSummaryLabel: string;
  formAttachLabel: string;
  formSubmitLabel: string;
  formSealingLabel: string;
  // Public verify page
  verifyEyebrow: string;
  verifyTitle: string;
  verifySubtitle: string;
  verifyTokenLabel: string;
  verifyCommitmentLabel: string;
  verifyBtn: string;
  verifyCheckingBtn: string;
  verifyRequireChain: string;
  verifyResultLabel: string;
  verifyVerifiedSentence: string;
  verifyNotVerifiedSentence: string;
  verifyPendingSentence: string;
  verifyGuestNotAnchored: string;
  verifyReturnBtn: string;
}

const EN: Translations = {
  portalTag: 'Public Record Verification Portal',
  demoEnvNotice: 'Demo environment — use sample records only',
  securityNoticeLink: 'Security & legal notice',
  navRegistry: 'Registry',
  navVerify: 'Verify Proof',
  navTimeline: 'Audit Log',
  navOffline: 'Offline Vault',
  navRelief: 'Relief Escrow',
  connectWallet: 'Connect wallet',
  heroEyebrow: 'Tamper-Evident Digital Record Registry',
  heroTitle: "Prove a record hasn't changed, without showing it to anyone.",
  heroSubtitle:
    'Seal records locally using salted SHA-256 cryptography, link entries in a tamper-evident chain, and issue privacy-preserving QR proofs anyone can independently verify.',
  heroOpenRegistry: 'Open Record Registry',
  heroVerifyProof: 'Verify External Proof',
  heroForgeBtn: 'Try to forge it',
  livePanelTitle: 'Live Registry Verification',
  chainValid: 'Chain valid',
  chainBroken: 'Tamper detected',
  sealedRecordsLabel: 'Sealed Records',
  verifiedEntriesLabel: 'Verified Entries',
  latestRootLabel: 'Latest Merkle Root (v2)',
  copyLabel: 'Copy',
  copiedLabel: 'Copied',
  lookupLabel: 'Quick Proof Lookup',
  lookupHint: 'Enter a record ID or public verification token.',
  lookupCheck: 'Check',
  storyBadge: 'Fictional example',
  storyHeading: 'How a single altered digit gets caught',
  storySteps: [
    {
      num: '01',
      title: 'Weaver seals the agreement',
      body: 'A handloom weaver records a fictional ₹12,000 advance payment agreement. Only a salted SHA-256 fingerprint is sealed—the agreement text stays private.',
    },
    {
      num: '02',
      title: 'Someone changes the amount',
      body: 'Weeks later, someone edits one digit from ₹12,000 to ₹2,000. The new SHA-256 fingerprint changes completely and breaks the linked record chain.',
    },
    {
      num: '03',
      title: 'QR proof exposes the edit',
      body: 'Scanning the original QR proof compares the fingerprints and immediately flags NOT VERIFIED—without revealing private personal details.',
    },
  ],
  forgeTitle: 'Try to forge a sealed record',
  forgeSubtitle:
    'We loaded a fictional sample record and changed one word. Every edit recomputes the real SHA-256 hash in your browser.',
  forgeOriginalLabel: 'Original sealed text',
  forgeEditedLabel: 'Tampered text (edit freely)',
  forgeOldHashLabel: 'Original SHA-256 hash',
  forgeNewHashLabel: 'Live recomputed SHA-256 hash (changed characters highlighted)',
  forgeRestoreBtn: 'Restore original',
  forgeTamperAgainBtn: 'Change one word',
  forgeCloseBtn: 'Close',
  forgeChainBroken: 'CHAIN BROKEN — Hash mismatch detected across linked blocks',
  forgeChainIntact: 'CHAIN VALID — Fingerprint matches the sealed record exactly',
  forgeCharsChanged: 'of 64 hex characters changed',
  formHeading: 'New Sample Record Entry',
  formWarning:
    'Do not upload real identity documents, wills or legal contracts in this demo. Use fictional titles like “Sample record 001”. Raw file names and salts are never sent on-chain.',
  formTypeLabel: 'Record type',
  formTitleLabel: 'Title or plot reference',
  formDistrictLabel: 'City / District',
  formInitialsLabel: 'Initials',
  formSummaryLabel: 'Summary / promise terms',
  formAttachLabel: 'Attach file (hashed locally)',
  formSubmitLabel: 'Seal Record',
  formSealingLabel: 'Sealing…',
  verifyEyebrow: 'Public Proof Verification · Zero Plaintext Exposure',
  verifyTitle: 'One-scan proof checker.',
  verifySubtitle:
    'Checks a public verification ID or scanned QR proof against its cryptographic fingerprint and Merkle root. Raw record text, filenames, salts, and personal data are never shown.',
  verifyTokenLabel: 'Public verification ID',
  verifyCommitmentLabel: 'Optional commitment hash to match',
  verifyBtn: 'Verify',
  verifyCheckingBtn: 'Checking…',
  verifyRequireChain: 'Require on-chain blockchain anchor (returns PENDING if not yet anchored)',
  verifyResultLabel: 'Verification Result',
  verifyVerifiedSentence: 'This proof matches the sealed fingerprint and has not been altered.',
  verifyNotVerifiedSentence:
    'This proof does not match the original sealed record—it may be altered, revoked, or invalid.',
  verifyPendingSentence:
    'The cryptographic check needs an online connection or blockchain anchor before it can be finalized.',
  verifyGuestNotAnchored:
    'Guest Demo local proof — checked in your browser only and NOT anchored on-chain.',
  verifyReturnBtn: 'Return to Amaanat workspace',
};

const HI: Translations = {
  portalTag: 'सार्वजनिक रिकॉर्ड सत्यापन पोर्टल',
  demoEnvNotice: 'डेमो वातावरण — केवल नमूना रिकॉर्ड का उपयोग करें',
  securityNoticeLink: 'सुरक्षा और कानूनी सूचना',
  navRegistry: 'रजिस्ट्री',
  navVerify: 'प्रमाण जाँचें',
  navTimeline: 'ऑडिट लॉग',
  navOffline: 'ऑफ़लाइन वॉल्ट',
  navRelief: 'राहत एस्क्रो',
  connectWallet: 'वॉलेट जोड़ें',
  heroEyebrow: 'छेड़छाड़-रोधी डिजिटल रिकॉर्ड रजिस्ट्री',
  heroTitle: 'किसी को दिखाए बिना साबित करें कि रिकॉर्ड बदला नहीं गया है।',
  heroSubtitle:
    'सॉल्टेड SHA-256 क्रिप्टोग्राफी से रिकॉर्ड को अपने डिवाइस पर सील करें, उन्हें एक श्रृंखला में जोड़ें, और ऐसा QR प्रमाण बनाएँ जिसे कोई भी जाँच सके।',
  heroOpenRegistry: 'रिकॉर्ड रजिस्ट्री खोलें',
  heroVerifyProof: 'बाहरी प्रमाण जाँचें',
  heroForgeBtn: 'बदलने की कोशिश करें',
  livePanelTitle: 'लाइव रजिस्ट्री सत्यापन',
  chainValid: 'श्रृंखला सही है',
  chainBroken: 'छेड़छाड़ मिली',
  sealedRecordsLabel: 'सील रिकॉर्ड',
  verifiedEntriesLabel: 'सत्यापित प्रविष्टियाँ',
  latestRootLabel: 'नवीनतम मर्कल रूट (v2)',
  copyLabel: 'कॉपी करें',
  copiedLabel: 'कॉपी हुआ',
  lookupLabel: 'त्वरित प्रमाण खोज',
  lookupHint: 'रिकॉर्ड आईडी या सार्वजनिक सत्यापन टोकन दर्ज करें।',
  lookupCheck: 'जाँचें',
  storyBadge: 'काल्पनिक उदाहरण',
  storyHeading: 'एक अंक बदलने पर धोखाधड़ी कैसे पकड़ी जाती है',
  storySteps: [
    {
      num: '01',
      title: 'बुनकर समझौता सील करता है',
      body: 'एक हथकरघा बुनकर ₹12,000 के काल्पनिक अग्रिम भुगतान समझौते को सील करता है। केवल SHA-256 फिंगरप्रिंट सेव होता है—निजी पाठ सुरक्षित रहता है।',
    },
    {
      num: '02',
      title: 'कोई राशि बदल देता है',
      body: 'कुछ हफ़्ते बाद कोई ₹12,000 को ₹2,000 कर देता है। नया SHA-256 हैश पूरी तरह बदल जाता है और रिकॉर्ड श्रृंखला टूट जाती है।',
    },
    {
      num: '03',
      title: 'QR प्रमाण बदलाव दिखा देता है',
      body: 'मूल QR कोड स्कैन करने पर फिंगरप्रिंट मेल नहीं खाते और तुरंत NOT VERIFIED दिखता है—बिना निजी जानकारी उजागर किए।',
    },
  ],
  forgeTitle: 'सील किए गए रिकॉर्ड को बदलने की कोशिश करें',
  forgeSubtitle:
    'हमने एक काल्पनिक नमूना रिकॉर्ड लोड किया है और एक शब्द बदला है। हर बदलाव पर आपका ब्राउज़र असली SHA-256 हैश दोबारा बनाता है।',
  forgeOriginalLabel: 'मूल सील पाठ',
  forgeEditedLabel: 'बदला हुआ पाठ (आप भी बदलें)',
  forgeOldHashLabel: 'मूल SHA-256 हैश',
  forgeNewHashLabel: 'नया SHA-256 हैश (बदले हुए अक्षर हाइलाइट हैं)',
  forgeRestoreBtn: 'मूल वापस लाएँ',
  forgeTamperAgainBtn: 'एक शब्द बदलें',
  forgeCloseBtn: 'बंद करें',
  forgeChainBroken: 'श्रृंखला टूटी — जुड़े हुए ब्लॉक में हैश मेल नहीं खाता',
  forgeChainIntact: 'श्रृंखला सही — फिंगरप्रिंट मूल सील रिकॉर्ड से मेल खाता है',
  forgeCharsChanged: '64 में से अक्षर बदल गए',
  formHeading: 'नया नमूना रिकॉर्ड जोड़ें',
  formWarning:
    'इस डेमो में असली पहचान पत्र, वसीयत या कानूनी दस्तावेज़ अपलोड न करें। केवल काल्पनिक नाम उपयोग करें। फ़ाइल का नाम या सॉल्ट ब्लॉकचेन पर नहीं जाता।',
  formTypeLabel: 'रिकॉर्ड प्रकार',
  formTitleLabel: 'शीर्षक या संदर्भ',
  formDistrictLabel: 'शहर / जिला',
  formInitialsLabel: 'आद्याक्षर',
  formSummaryLabel: 'सारांश / समझौते की शर्तें',
  formAttachLabel: 'फ़ाइल जोड़ें (यहीं हैश होगी)',
  formSubmitLabel: 'रिकॉर्ड सील करें',
  formSealingLabel: 'सील हो रहा है…',
  verifyEyebrow: 'सार्वजनिक प्रमाण सत्यापन · कोई निजी डेटा नहीं',
  verifyTitle: 'एक-स्कैन प्रमाण जाँचकर्ता।',
  verifySubtitle:
    'सार्वजनिक सत्यापन आईडी या स्कैन किए गए QR प्रमाण की जाँच उसके फिंगरप्रिंट और मर्कल रूट से करता है। मूल पाठ या निजी जानकारी कभी नहीं दिखाई जाती।',
  verifyTokenLabel: 'सार्वजनिक सत्यापन आईडी',
  verifyCommitmentLabel: 'वैकल्पिक कमिटमेंट हैश मिलान',
  verifyBtn: 'सत्यापित करें',
  verifyCheckingBtn: 'जाँच जारी…',
  verifyRequireChain: 'ऑन-चेन ब्लॉकचेन एंकर अनिवार्य करें (एंकर न होने पर PENDING दिखेगा)',
  verifyResultLabel: 'सत्यापन परिणाम',
  verifyVerifiedSentence: 'यह प्रमाण मूल सील फिंगरप्रिंट से मेल खाता है और इसमें कोई बदलाव नहीं हुआ है।',
  verifyNotVerifiedSentence:
    'यह प्रमाण मूल रिकॉर्ड से मेल नहीं खाता—इसे बदला या रद्द किया गया हो सकता है।',
  verifyPendingSentence:
    'अंतिम जाँच के लिए इंटरनेट कनेक्शन या ब्लॉकचेन एंकर की प्रतीक्षा है।',
  verifyGuestNotAnchored:
    'गेस्ट डेमो स्थानीय प्रमाण — केवल ब्राउज़र में जाँचा गया, ब्लॉकचेन पर एंकर नहीं है।',
  verifyReturnBtn: 'अमानत कार्यस्थल पर लौटें',
};

const TE: Translations = {
  portalTag: 'ప్రజా రికార్డు నిర్ధారణ పోర్టల్',
  demoEnvNotice: 'డెమో వాతావరణం — నమూనా రికార్డులను మాత్రమే ఉపయోగించండి',
  securityNoticeLink: 'భద్రత & చట్టపరమైన సూచన',
  navRegistry: 'రిజిస్ట్రీ',
  navVerify: 'ప్రూఫ్ తనిఖీ',
  navTimeline: 'ఆడిట్ లాగ్',
  navOffline: 'ఆఫ్‌లైన్ వాల్ట్',
  navRelief: 'రిలీఫ్ ఎస్క్రో',
  connectWallet: 'వాలెట్ కనెక్ట్',
  heroEyebrow: 'మార్పులు గుర్తించే డిజిటల్ రికార్డు రిజిస్ట్రీ',
  heroTitle: 'రికార్డును ఎవరికీ చూపకుండానే అది మారలేదని నిరూపించండి.',
  heroSubtitle:
    'సల్టెడ్ SHA-256 క్రిప్టోగ్రఫీతో మీ పరికరంలోనే రికార్డులను సీల్ చేయండి, వాటిని ఒక గొలుసుగా జోడించి, ఎవరైనా స్వతంత్రంగా తనిఖీ చేయగల QR ప్రూఫ్ ఇవ్వండి.',
  heroOpenRegistry: 'రికార్డు రిజిస్ట్రీ తెరవండి',
  heroVerifyProof: 'బాహ్య ప్రూఫ్ తనిఖీ చేయండి',
  heroForgeBtn: 'మార్చడానికి ప్రయత్నించండి',
  livePanelTitle: 'లైవ్ రిజిస్ట్రీ నిర్ధారణ',
  chainValid: 'చైన్ సరైనది',
  chainBroken: 'మార్పు గుర్తించబడింది',
  sealedRecordsLabel: 'సీల్ చేసిన రికార్డులు',
  verifiedEntriesLabel: 'నిర్ధారించిన ఎంట్రీలు',
  latestRootLabel: 'తాజా మెర్కిల్ రూట్ (v2)',
  copyLabel: 'కాపీ',
  copiedLabel: 'కాపీ అయింది',
  lookupLabel: 'త్వరిత ప్రూఫ్ శోధన',
  lookupHint: 'రికార్డు ఐడీ లేదా పబ్లిక్ వెరిఫికేషన్ టోకెన్ నమోదు చేయండి.',
  lookupCheck: 'తనిఖీ',
  storyBadge: 'కల్పిత ఉదాహరణ',
  storyHeading: 'ఒక్క అంకె మార్చినా మోసం ఎలా బయటపడుతుంది',
  storySteps: [
    {
      num: '01',
      title: 'నేతన్న ఒప్పందాన్ని సీల్ చేస్తారు',
      body: 'ఒక చేనేత కార్మికుడు ₹12,000 కల్పిత అడ్వాన్స్ ఒప్పందాన్ని సీల్ చేస్తారు. SHA-256 ఫింగర్‌ప్రింట్ మాత్రమే భద్రపరచబడుతుంది—వివరాలు ప్రైవేట్‌గా ఉంటాయి.',
    },
    {
      num: '02',
      title: 'ఎవరో మొత్తాన్ని మారుస్తారు',
      body: 'తరువాత ఎవరో ₹12,000 ను ₹2,000 గా మారుస్తారు. వెంటనే SHA-256 హ్యాష్ పూర్తిగా మారిపోయి, రికార్డు చైన్ విరిగిపోతుంది.',
    },
    {
      num: '03',
      title: 'QR ప్రూఫ్ మార్పును బయటపెడుతుంది',
      body: 'అసలు QR కోడ్ స్కాన్ చేస్తే హ్యాష్‌లు సరిపోక NOT VERIFIED అని చూపుతుంది—వ్యక్తిగత వివరాలు బహిర్గతం కావు.',
    },
  ],
  forgeTitle: 'సీల్ చేసిన రికార్డును మార్చి చూడండి',
  forgeSubtitle:
    'మేము ఒక కల్పిత నమూనా రికార్డును లోడ్ చేసి ఒక పదాన్ని మార్చాము. ప్రతి మార్పుకు మీ బ్రౌజర్ నిజమైన SHA-256 హ్యాష్‌ను మళ్లీ లెక్కిస్తుంది.',
  forgeOriginalLabel: 'అసలు సీల్ చేసిన పాఠ్యం',
  forgeEditedLabel: 'మార్చిన పాఠ్యం (మీరూ మార్చి చూడండి)',
  forgeOldHashLabel: 'అసలు SHA-256 హ్యాష్',
  forgeNewHashLabel: 'కొత్త SHA-256 హ్యాష్ (మారిన అక్షరాలు హైలైట్ అయ్యాయి)',
  forgeRestoreBtn: 'అసలుది పునరుద్ధరించు',
  forgeTamperAgainBtn: 'ఒక పదం మార్చు',
  forgeCloseBtn: 'మూసివేయి',
  forgeChainBroken: 'చైన్ విరిగింది — లింక్ అయిన బ్లాక్‌లో హ్యాష్ సరిపోలలేదు',
  forgeChainIntact: 'చైన్ సరైనది — ఫింగర్‌ప్రింట్ అసలు రికార్డుతో సరిపోలింది',
  forgeCharsChanged: '64 అక్షరాలలో మారినవి',
  formHeading: 'కొత్త నమూనా రికార్డు నమోదు',
  formWarning:
    'ఈ డెమోలో అసలు గుర్తింపు పత్రాలు లేదా చట్టపరమైన ఒప్పందాలను అప్‌లోడ్ చేయవద్దు. కల్పిత పేర్లు మాత్రమే వాడండి. ఫైల్ పేర్లు లేదా సాల్ట్ బ్లాక్‌చైన్‌కు వెళ్లవు.',
  formTypeLabel: 'రికార్డు రకం',
  formTitleLabel: 'శీర్షిక లేదా రిఫరెన్స్',
  formDistrictLabel: 'నగరం / జిల్లా',
  formInitialsLabel: 'ఇనీషియల్స్',
  formSummaryLabel: 'సారాంశం / ఒప్పంద వివరాలు',
  formAttachLabel: 'ఫైల్ జోడించండి (ఇక్కడే హ్యాష్ అవుతుంది)',
  formSubmitLabel: 'రికార్డు సీల్ చేయండి',
  formSealingLabel: 'సీల్ అవుతోంది…',
  verifyEyebrow: 'పబ్లిక్ ప్రూఫ్ నిర్ధారణ · ప్రైవేట్ డేటా చూపదు',
  verifyTitle: 'వన్-స్కాన్ ప్రూఫ్ తనిఖీ.',
  verifySubtitle:
    'పబ్లిక్ వెరిఫికేషన్ ఐడీ లేదా స్కాన్ చేసిన QR ప్రూఫ్‌ను దాని క్రిప్టోగ్రాఫిక్ ఫింగర్‌ప్రింట్ మరియు మెర్కిల్ రూట్‌తో సరిపోల్చుతుంది. అసలు పాఠ్యం చూపబడదు.',
  verifyTokenLabel: 'పబ్లిక్ వెరిఫికేషన్ ఐడీ',
  verifyCommitmentLabel: 'ఐచ్ఛిక కమిట్‌మెంట్ హ్యాష్ సరిపోలిక',
  verifyBtn: 'నిర్ధారించు',
  verifyCheckingBtn: 'తనిఖీ చేస్తోంది…',
  verifyRequireChain: 'ఆన్-చైన్ బ్లాక్‌చైన్ యాంకర్ తప్పనిసరి (లేకపోతే PENDING వస్తుంది)',
  verifyResultLabel: 'నిర్ధారణ ఫలితం',
  verifyVerifiedSentence: 'ఈ ప్రూఫ్ అసలు సీల్ ఫింగర్‌ప్రింట్‌తో సరిపోలింది మరియు మార్చబడలేదు.',
  verifyNotVerifiedSentence:
    'ఈ ప్రూఫ్ అసలు రికార్డుతో సరిపోలలేదు—మార్చబడినది లేదా రద్దు చేయబడినది కావచ్చు.',
  verifyPendingSentence:
    'తుది నిర్ధారణ కోసం ఇంటర్నెట్ కనెక్షన్ లేదా బ్లాక్‌చైన్ యాంకర్ అవసరం.',
  verifyGuestNotAnchored:
    'గెస్ట్ డెమో లోకల్ ప్రూఫ్ — మీ బ్రౌజర్‌లో మాత్రమే తనిఖీ చేయబడింది, బ్లాక్‌చైన్‌లో యాంకర్ చేయబడలేదు.',
  verifyReturnBtn: 'అమానత్ వర్క్‌స్పేస్‌కు తిరిగి వెళ్ళండి',
};

export const I18N: Record<Lang, Translations> = { en: EN, hi: HI, te: TE };

