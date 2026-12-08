// Tamil TTS alternatives investigation summary
console.log('=== Tamil TTS alternatives ===');
console.log('1. Google Cloud TTS: ta-IN WaveNet voices, 1M chars/month free, requires GCP billing account');
console.log('2. Azure Neural TTS: ta-IN Neural voices, 500K chars/month free, requires Azure billing account');
console.log('3. Browser speechSynthesis ta-IN: free, depends on OS Tamil voice pack being installed');
console.log('4. HuggingFace MMS-TTS (Meta): open-source, free tier rate-limited, requires HF token');
console.log('5. ILMU TTS: generates Tamil audio but pronunciation unnatural (user verified)');
console.log('');
console.log('Recommendation: use browser speechSynthesis with ta-IN as the Tamil TTS fallback');
console.log('(zero cost, no approval needed), and ask the user to install the Windows Tamil');
console.log('language pack if not present. If quality is still insufficient, request approval');
console.log('for Azure Neural TTS free tier.');
