/**
 * CareLingo patient-interface translations — English, Bahasa Melayu, Tamil, Mandarin.
 * Keys are stable identifiers; en values double as fallbacks for missing keys.
 * Voice (TTS) strings reuse the same text so spoken output matches the display.
 */
export const LANGUAGES = [
  ['en', 'English', 'English'],
  ['ms', 'Bahasa Melayu', 'Bahasa Melayu'],
  ['ta', 'தமிழ்', 'Tamil'],
  ['zh', '中文', 'Mandarin'],
];

const T = {
  // Splash / language select
  'splash.tagline': {
    en: 'Healthcare begins with your voice.',
    ms: 'Penjagaan kesihatan bermula dengan suara anda.',
    ta: 'சுகாதார சேவை உங்கள் குரலில் தொடங்குகிறது.',
    zh: '医疗保健从您的声音开始。',
  },
  'splash.getStarted': {
    en: 'Get Started →', ms: 'Mula →', ta: 'தொடங்கு →', zh: '开始 →',
  },
  'lang.choose': {
    en: 'Choose your language',
    ms: 'Pilih bahasa anda',
    ta: 'உங்கள் மொழியைத் தேர்ந்தெடுக்கவும்',
    zh: '选择您的语言',
  },
  'lang.continue': {
    en: 'Continue', ms: 'Teruskan', ta: 'தொடரவும்', zh: '继续',
  },
  'lang.canChangeLater': {
    en: 'You can change this anytime in Profile.',
    ms: 'Anda boleh menukar ini bila-bila masa dalam Profil.',
    ta: 'இதை எப்போது வேண்டுமானாலும் சுயவிவரத்தில் மாற்றலாம்.',
    zh: '您可以随时在“个人资料”中更改。',
  },

  // Login
  'login.welcome': {
    en: 'Welcome back',
    ms: 'Selamat kembali',
    ta: 'மீண்டும் வருக',
    zh: '欢迎回来',
  },
  'login.subtitle': {
    en: 'Patient and family portals — administrators use a separate login.',
    ms: 'Portal pesakit dan keluarga — pentadbir menggunakan log masuk berasingan.',
    ta: 'நோயாளி மற்றும் குடும்ப தளங்கள் — நிர்வாகிகள் தனித்த உள்நுழைவைப் பயன்படுத்துகிறார்கள்.',
    zh: '患者与家庭门户 — 管理员使用单独的登录。',
  },
  'login.iam': { en: 'I am a…', ms: 'Saya seorang…', ta: 'நான்…', zh: '我是……' },
  'login.patient': { en: 'Patient', ms: 'Pesakit', ta: 'நோயாளி', zh: '患者' },
  'login.familyMember': { en: 'Family member', ms: 'Ahli keluarga', ta: 'குடும்ப உறுப்பினர்', zh: '家庭成员' },
  'login.email': { en: 'Email', ms: 'E-mel', ta: 'மின்னஞ்சல்', zh: '电子邮件' },
  'login.password': { en: 'Password', ms: 'Kata laluan', ta: 'கடவுச்சொல்', zh: '密码' },
  'login.logIn': { en: 'Log In', ms: 'Log Masuk', ta: 'உள்நுழைக', zh: '登录' },
  'login.createAccount': { en: 'Create account', ms: 'Buat akaun', ta: 'கணக்கை உருவாக்கு', zh: '创建账户' },
  'login.forgotPassword': { en: 'Forgot password?', ms: 'Lupa kata laluan?', ta: 'கடவுச்சொல்லை மறந்தீர்களா?', zh: '忘记密码？' },
  'login.clinicStaff': {
    en: 'Clinic staff? Use the',
    ms: 'Staf klinik? Gunakan',
    ta: 'கிளினிக் ஊழியரா? பயன்படுத்துங்கள்',
    zh: '诊所员工？请使用',
  },
  'login.adminLogin': { en: 'Administrator Login', ms: 'Log Masuk Pentadbir', ta: 'நிர்வாகி உள்நுழைவு', zh: '管理员登录' },
  'login.wrongPortal': {
    en: 'This account is registered as',
    ms: 'Akaun ini didaftarkan sebagai',
    ta: 'இந்தக் கணக்கு பதிவு செய்யப்பட்டது',
    zh: '此账户注册为',
  },
  'login.useCorrectPortal': {
    en: '— please use the correct portal.',
    ms: '— sila gunakan portal yang betul.',
    ta: '— சரியான தளத்தைப் பயன்படுத்துங்கள்.',
    zh: '— 请使用正确的门户。',
  },

  // Common
  'common.logOut': { en: 'Log out', ms: 'Log keluar', ta: 'வெளியேறு', zh: '退出' },
  'common.loading': { en: 'Loading…', ms: 'Memuatkan…', ta: 'ஏற்றுகிறது…', zh: '加载中……' },
  'common.back': { en: 'Back', ms: 'Kembali', ta: 'பின்செல்', zh: '返回' },
  'common.send': { en: 'Send', ms: 'Hantar', ta: 'அனுப்பு', zh: '发送' },
  'common.confirm': { en: 'Confirm', ms: 'Sahkan', ta: 'உறுதிப்படுத்து', zh: '确认' },
  'common.cancel': { en: 'Cancel', ms: 'Batal', ta: 'ரத்து', zh: '取消' },
  'common.patientPortal': { en: 'Patient Portal', ms: 'Portal Pesakit', ta: 'நோயாளி தளம்', zh: '患者门户' },
  'common.familyPortal': { en: 'Family Portal', ms: 'Portal Keluarga', ta: 'குடும்ப தளம்', zh: '家庭门户' },

  // Bottom nav / patient nav
  'nav.home': { en: 'Home', ms: 'Utama', ta: 'முகப்பு', zh: '首页' },
  'nav.talk': { en: 'Talk', ms: 'Bercakap', ta: 'பேசு', zh: '语音' },
  'nav.queue': { en: 'Queue', ms: 'Giliran', ta: 'வரிசை', zh: '排队' },
  'nav.bookings': { en: 'Bookings', ms: 'Tempahan', ta: 'முன்பதிவுகள்', zh: '预约' },
  'nav.profile': { en: 'Profile', ms: 'Profil', ta: 'சுயவிவரம்', zh: '个人资料' },

  // Patient home
  'home.hello': { en: 'Hello', ms: 'Hai', ta: 'வணக்கம்', zh: '您好' },
  'home.tapMicrophone': {
    en: 'Tap the microphone below and just speak — no perfect sentences needed.',
    ms: 'Tekan mikrofon di bawah dan bercakap sahaja — ayat tak perlu sempurna.',
    ta: 'கீழே உள்ள மைக்கைத் தட்டி பேசுங்கள் — சரியான வாக்கியங்கள் தேவையில்லை.',
    zh: '点击下面的麦克风直接说话 — 不需要完整的句子。',
  },
  'home.talkToAI': {
    en: 'Talk to AI Receptionist',
    ms: 'Bercakap dengan AI',
    ta: 'AI உதவியாளரிடம் பேசுங்கள்',
    zh: '与 AI 接待员交谈',
  },
  'home.whatToDo': {
    en: 'What would you like to do?',
    ms: 'Apa yang anda mahu buat?',
    ta: 'என்ன செய்ய விரும்புகிறீர்கள்?',
    zh: '您想做什么？',
  },
  'qa.talkToAI': { en: 'Talk to AI', ms: 'Bercakap AI', ta: 'AI பேசு', zh: 'AI 语音' },
  'qa.bookAppointment': { en: 'Book Appointment', ms: 'Buat Temu Janji', ta: 'முன்பதிவு', zh: '预约' },
  'qa.myQueue': { en: 'My Queue', ms: 'Giliran Saya', ta: 'என் வரிசை', zh: '我的排队' },
  'qa.scanCard': { en: 'Scan Card', ms: 'Imbas Kad', ta: 'கார்டு ஸ்கேன்', zh: '扫描卡片' },
  'qa.navigation': { en: 'Hospital Navigation', ms: 'Navigasi Hospital', ta: 'மருத்துவமனை வழிசெலுத்தல்', zh: '医院导航' },
  'qa.familyBridge': { en: 'Family Bridge', ms: 'Jambatan Keluarga', ta: 'குடும்ப பாலம்', zh: '家庭桥梁' },
  'qa.humanAssistance': { en: 'Human Assistance', ms: 'Bantuan Manusia', ta: 'மனித உதவி', zh: '人工协助' },

  // Queue
  'queue.title': { en: 'My Queue Number', ms: 'Nombor Giliran Saya', ta: 'என் வரிசை எண்', zh: '我的排队号码' },
  'queue.notInQueue': {
    en: 'You are not in the queue yet.',
    ms: 'Anda belum dalam giliran.',
    ta: 'நீங்கள் இன்னும் வரிசையில் இல்லை.',
    zh: '您还没有排队。',
  },
  'queue.checkIn': { en: 'Check in', ms: 'Daftar masuk', ta: 'பதிவு செய்க', zh: '签到' },
  'queue.nowServing': { en: 'Now serving', ms: 'Sedang dilayan', ta: 'இப்போது வழங்கப்படுகிறது', zh: '正在服务' },
  'queue.ahead': {
    en: 'patient(s) ahead of you',
    ms: 'pesakit di hadapan anda',
    ta: 'நோயாளிகள் உங்களுக்கு முன்',
    zh: '位患者排在您前面',
  },

  // Bookings
  'bookings.title': { en: 'My Bookings', ms: 'Tempahan Saya', ta: 'என் முன்பதிவுகள்', zh: '我的预约' },
  'bookings.none': {
    en: 'No appointments yet. Book one with the AI receptionist or the booking form.',
    ms: 'Tiada temu janji lagi. Tempah dengan AI atau borang tempahan.',
    ta: 'இன்னும் முன்பதிவு இல்லை. AI அல்லது முன்பதிவு படிவத்தைப் பயன்படுத்துங்கள்.',
    zh: '还没有预约。请使用 AI 接待员或预约表单。',
  },
  'bookings.new': { en: 'Book new appointment', ms: 'Tempah temu janji baru', ta: 'புதிய முன்பதிவு', zh: '新的预约' },
  'bookings.reference': { en: 'Reference', ms: 'Rujukan', ta: 'குறிப்பு', zh: '编号' },
  'bookings.cancel': { en: 'Cancel appointment', ms: 'Batalkan temu janji', ta: 'முன்பதிவை ரத்து செய்', zh: '取消预约' },
  'bookings.reschedule': { en: 'Reschedule', ms: 'Tukar masa', ta: 'நேரம் மாற்று', zh: '改期' },

  // Profile
  'profile.title': { en: 'My Profile', ms: 'Profil Saya', ta: 'என் சுயவிவரம்', zh: '我的个人资料' },
  'profile.language': { en: 'Language', ms: 'Bahasa', ta: 'மொழி', zh: '语言' },
  'profile.name': { en: 'Name', ms: 'Nama', ta: 'பெயர்', zh: '姓名' },
  'profile.textSize': {
    en: 'Text size', ms: 'Saiz teks', ta: 'எழுத்து அளவு', zh: '文字大小',
  },
  'profile.textSizeHint': {
    en: 'Applies immediately and is remembered on this device.',
    ms: 'Terus digunakan dan diingati pada peranti ini.',
    ta: 'உடனடியாகப் பயன்படும் மற்றும் இந்த சாதனத்தில் நினவில் இருக்கும்.',
    zh: '立即生效，并在此设备上记住。',
  },
  'profile.saved': { en: 'Saved ✓', ms: 'Disimpan ✓', ta: 'சேமிக்கப்பட்டது ✓', zh: '已保存 ✓' },

  // Notifications
  'notif.title': { en: 'Notifications', ms: 'Pemberitahuan', ta: 'அறிவிப்புகள்', zh: '通知' },
  'notif.none': { en: 'No notifications yet.', ms: 'Tiada pemberitahuan lagi.', ta: 'இன்னும் அறிவிப்புகள் இல்லை.', zh: '暂无通知。' },

  // Help page
  'help.title': { en: 'Help & Human Assistance', ms: 'Bantuan & Bantuan Manusia', ta: 'உதவி & மனித உதவி', zh: '帮助与人工协助' },
  'help.aiNote': { en: 'answers instantly', ms: 'menjawab serta-merta', ta: 'உடனடியாக பதிலளிக்கும்', zh: '即时回答' },
  'help.notAI': {
    en: 'connects you to real clinic staff — a human, not AI.',
    ms: 'menghubungkan anda dengan staf klinik sebenar — manusia, bukan AI.',
    ta: 'உண்மையான கிளினிக் ஊழியர்களுடன் உங்களை இணைக்கிறது — மனிதர், AI அல்ல.',
    zh: '为您连接真正的诊所员工 — 是人，不是 AI。',
  },
  'help.familyNote': {
    en: '(separate page) is for your own family members.',
    ms: '(halaman berasingan) adalah untuk ahli keluarga anda.',
    ta: '(தனிப்பக்கம்) உங்கள் குடும்ப உறுப்பினர்களுக்கு.',
    zh: '（独立页面）是给您自己的家庭成员的。',
  },
  'help.liveChat': { en: 'Live Chat', ms: 'Sembang Langsung', ta: 'நேரடி அரட்டை', zh: '实时聊天' },
  'help.chatWithStaff': { en: 'Chat with clinic staff', ms: 'Semban dengan staf klinik', ta: 'கிளினிக் ஊழியர்களுடன் அரட்டை', zh: '与诊所员工聊天' },
  'help.callClinic': { en: 'Call Clinic', ms: 'Telefon Klinik', ta: 'கிளினிக்கை அழைக்க', zh: '致电诊所' },
  'help.openDialler': { en: 'Open your phone dialler', ms: 'Buka pendail telefon', ta: 'உங்கள் ஃபோன் டயலரைத் திறக்கவும்', zh: '打开手机拨号器' },
  'help.callback': { en: 'Request a Callback', ms: 'Minta Panggilan Balik', ta: 'திரும்ப அழைப்பு கோருக', zh: '请求回电' },
  'help.staffCall': { en: 'Staff will phone you back', ms: 'Staf akan menghubungi anda', ta: 'ஊழியர்கள் உங்களை அழைப்பார்கள்', zh: '员工会回电给您' },
  'help.history': { en: 'My History', ms: 'Sejarah Saya', ta: 'என் வரலாறு', zh: '我的记录' },
  'help.pastRequests': { en: 'Past assistance requests', ms: 'Permintaan bantuan lepas', ta: 'முந்தைய உதவி கோரிக்கைகள்', zh: '过去的协助请求' },

  // Family Bridge basics
  'fb.title': { en: 'Family Bridge', ms: 'Jambatan Keluarga', ta: 'குடும்ப பாலம்', zh: '家庭桥梁' },
  'fb.myFamily': { en: 'My family members', ms: 'Ahli keluarga saya', ta: 'என் குடும்ப உறுப்பினர்கள்', zh: '我的家庭成员' },
  'fb.askForHelp': { en: 'Ask my family for help', ms: 'Minta bantuan keluarga', ta: 'குடும்பத்திடம் உதவி கேளுங்கள்', zh: '请家人帮忙' },
  'fb.myRequests': { en: 'My help requests', ms: 'Permintaan bantuan saya', ta: 'என் உதவி கோரிக்கைகள்', zh: '我的求助请求' },

  // Appointment slots / booking
  'book.title': { en: 'Book an Appointment', ms: 'Buat Temu Janji', ta: 'முன்பதிவு செய்யுங்கள்', zh: '预约' },
  'book.date': { en: 'Date', ms: 'Tarikh', ta: 'தேதி', zh: '日期' },
  'book.time': { en: 'Time', ms: 'Masa', ta: 'நேரம்', zh: '时间' },
  'book.doctor': { en: 'Doctor', ms: 'Doktor', ta: 'மருத்துவர்', zh: '医生' },
  'book.confirmMsg': { en: 'Please check the details above, then press Confirm.', ms: 'Sila semak butiran di atas, kemudian tekan Sahkan.', ta: 'மேலே உள்ள விவரங்களைச் சரிபார்த்து உறுதிப்படுத்தவும்.', zh: '请核对以上信息，然后按“确认”。' },

  // Statuses
  'status.waiting': { en: 'Waiting for reply', ms: 'Menunggu jawapan', ta: 'பதிலுக்காக காத்திருக்கிறது', zh: '等待回复' },
  'status.inProgress': { en: 'In progress', ms: 'Sedang diproses', ta: 'செயல்படுகிறது', zh: '处理中' },
  'status.completed': { en: 'Completed', ms: 'Selesai', ta: 'முடிந்தது', zh: '已完成' },
  'status.cancelled': { en: 'Cancelled', ms: 'Dibatalkan', ta: 'ரத்து செய்யப்பட்டது', zh: '已取消' },
  'status.resolved': { en: 'Resolved', ms: 'Selesai', ta: 'தீர்க்கப்பட்டது', zh: '已解决' },
  'status.staffJoined': { en: 'Staff joined', ms: 'Staf menyertai', ta: 'ஊழியர் சேர்ந்தார்', zh: '员工已加入' },
  'status.waitingStaff': { en: 'Waiting for staff', ms: 'Menunggu staf', ta: 'ஊழியரை எதிர்பார்க்கிறது', zh: '等待员工' },

  // Family Bridge
  'fb.letFamilyHelp': {
    en: 'Let your family help you',
    ms: 'Biar keluarga anda membantu',
    ta: 'உங்கள் குடும்பத்தினர் உதவ அனுமதிக்கவும்',
    zh: '让家人帮助您',
  },
  'fb.addFamily': { en: '➕ Add a family member', ms: '➕ Tambah ahli keluarga', ta: '➕ குடும்ப உறுப்பினரைச் சேர்க்கவும்', zh: '➕ 添加家庭成员' },
  'fb.showCode': { en: '🔢 Show my invitation code', ms: '🔢 Tunjuk kod jemputan saya', ta: '🔢 என் அழைப்பு குறியீட்டைக் காட்டவும்', zh: '🔢 显示我的邀请码' },
  'fb.myFamily': { en: 'My family members', ms: 'Ahli keluarga saya', ta: 'என் குடும்ப உறுப்பினர்கள்', zh: '我的家庭成员' },
  'fb.connected': { en: 'Connected', ms: 'Bersambung', ta: 'இணைக்கப்பட்டது', zh: '已连接' },
  'fb.choosePermissions': { en: '⚙️ Choose what they can do', ms: '⚙️ Pilih apa yang boleh mereka buat', ta: '⚙️ அவர்கள் என்ன செய்யலாம் என்பதைத் தேர்வு செய்யவும்', zh: '⚙️ 选择他们可以做什么' },
  'fb.remove': { en: '🚫 Remove', ms: '🚫 Buang', ta: '🚫 நீக்கு', zh: '🚫 移除' },
  'fb.removeConfirm': { en: 'Yes, remove access', ms: 'Ya, buang akses', ta: 'ஆம், அணுகலை நீக்கவும்', zh: '是，移除权限' },
  'fb.noFamily': { en: 'No family members connected yet.', ms: 'Belum ada ahli keluarga bersambung.', ta: 'இன்னும் குடும்ப உறுப்பினர்கள் இணைக்கப்படவில்லை.', zh: '还没有连接家庭成员。' },
  'fb.noFamilyHint': { en: 'Use your invitation code above to add one.', ms: 'Guna kod jemputan di atas untuk tambah satu.', ta: 'மேலே உள்ள அழைப்பு குறியீட்டைப் பயன்படுத்தி ஒருவரைச் சேர்க்கவும்.', zh: '使用上面的邀请码添加一位。' },
  'fb.askHelp': { en: '🙋 Ask my family for help', ms: '🙋 Minta bantuan keluarga', ta: '🙋 குடும்பத்திடம் உதவி கேளுங்கள்', zh: '🙋 请家人帮忙' },
  'fb.connectFirst': {
    en: 'Connect a family member first, then you can ask them for help here.',
    ms: 'Sambungkan ahli keluarga dahulu, kemudian anda boleh minta bantuan di sini.',
    ta: 'முதலில் குடும்ப உறுப்பினரை இணைக்கவும், பிறகு இங்கே உதவி கேளுங்கள்.',
    zh: '先连接一位家庭成员，然后可以在这里请求帮助。',
  },
  'fb.myRequests': { en: '📋 My help requests', ms: '📋 Permintaan bantuan saya', ta: '📋 என் உதவி கோரிக்கைகள்', zh: '📋 我的求助请求' },
  'fb.conversation': { en: '💬 Conversation with your family member', ms: '💬 Perbualan dengan ahli keluarga anda', ta: '💬 குடும்ப உறுப்பினருடன் உரையாடல்', zh: '💬 与家庭成员的对话' },
  'fb.openConversation': { en: '💬 Open conversation', ms: '💬 Buka perbualan', ta: '💬 உரையாடலைத் திறக்கவும்', zh: '💬 打开对话' },
  'fb.closeConversation': { en: '🔼 Close conversation', ms: '🔼 Tutup perbualan', ta: '🔼 உரையாடலை மூடக்கவும்', zh: '🔼 关闭对话' },
  'fb.cancelRequest': { en: 'Cancel request', ms: 'Batalkan permintaan', ta: 'கோரிக்கையை ரத்து செய்', zh: '取消请求' },
  'fb.addMessagePlaceholder': { en: 'Add a message (optional)…', ms: 'Tambah mesej (pilihan)…', ta: 'செய்தியைச் சேர்க்கவும் (விருப்பம்)…', zh: '添加消息（可选）……' },
  'fb.sendRequest': { en: '📤 Send request', ms: '📤 Hantar permintaan', ta: '📤 கோரிக்கையை அனுப்பவும்', zh: '📤 发送请求' },
  'fb.type.help_book': { en: '📅 Help me book an appointment', ms: '📅 Tolong tempah temu janji', ta: '📅 முன்பதிவு செய்ய உதவுங்கள்', zh: '📅 帮我预约' },
  'fb.type.help_card': { en: '📄 Help me understand my card', ms: '📄 Tolong terangkan kad saya', ta: '📄 என் அட்டையை புரிந்துகொள்ள உதவுங்கள்', zh: '📄 帮我了解我的卡' },
  'fb.type.help_visit': { en: '🏥 Help me manage my visit', ms: '🏥 Tolong urus lawatan saya', ta: '🏥 என் வருகையை நிர்வகிக்க உதவுங்கள்', zh: '🏥 帮我管理就诊' },
  'fb.type.help_transport': { en: '🚗 Help with transportation', ms: '🚗 Tolong pengangkutan', ta: '🚗 போக்குவரத்து உதவி', zh: '🚗 帮我安排交通' },
  'fb.type.help_contact': { en: '📞 Please contact me', ms: '📞 Sila hubungi saya', ta: '📞 என்னைத் தொடர்பு கொள்ளுங்கள்', zh: '📞 请联系我' },
  'fb.type.help_other': { en: '❓ Other assistance', ms: '❓ Bantuan lain', ta: '❓ பிற உதவி', zh: '❓ 其他协助' },
  'fb.permAsk': { en: 'asks permission to', ms: 'meminta kebenaran untuk', ta: 'அனுமதி கேட்கிறார்', zh: '请求许可' },
  'fb.permForRequest': { en: 'for this request.', ms: 'untuk permintaan ini.', ta: 'இந்த கோரிக்கைக்கு.', zh: '用于此请求。' },
  'fb.approveTemp': { en: '✅ Approve (this request, 24h)', ms: '✅ Lulus (permintaan ini, 24 jam)', ta: '✅ அனுமதி (இந்த கோரிக்கை, 24 மணி)', zh: '✅ 批准（此请求，24小时）' },
  'fb.approveAlways': { en: '🔐 Always allow this', ms: '🔐 Sentiasa benarkan', ta: '🔐 எப்போதும் அனுமதி', zh: '🔐 始终允许' },
  'fb.decline': { en: '✖ Decline', ms: '✖ Tolak', ta: '✖ மறு', zh: '✖ 拒绝' },
  'fb.approvedTemp': { en: 'Approved — they can help with this request for 24 hours.', ms: 'Diluluskan — mereka boleh membantu permintaan ini selama 24 jam.', ta: 'அனுமதிக்கப்பட்டது — 24 மணி நேரத்திற்கு உதவ முடியும்.', zh: '已批准 — 他们可以在 24 小时内协助此请求。' },
  'fb.approvedAlways': {
    en: 'Approved — they can always do this now. You can change it anytime under “Choose what they can do”.',
    ms: 'Diluluskan — mereka sentiasa boleh berbuat demikian. Anda boleh menukarnya bila-bila masa.',
    ta: 'அனுமதிக்கப்பட்டது — இப்போது எப்போதும் செய்யலாம். எப்போது வேண்டுமானாலும் மாற்றலாம்.',
    zh: '已批准 — 现在他们始终可以这样做。您可以随时更改。',
  },

  // Intelligent dashboard
  'dash.nextAppointment': {
    en: 'Your next appointment', ms: 'Temu janji seterusnya anda', ta: 'உங்கள் அடுத்த முன்பதிவு', zh: '您的下一个预约',
  },
  'dash.yourQueue': {
    en: 'You are in the queue', ms: 'Anda dalam giliran', ta: 'நீங்கள் வரிசையில் உள்ளீர்கள்', zh: '您正在排队中',
  },
  'dash.queueNow': {
    en: 'Now serving {n}', ms: 'Sedang dilayan {n}', ta: 'இப்போது வழங்கப்படுவது {n}', zh: '正在服务 {n}',
  },
  'dash.suggested': {
    en: 'Suggested for you', ms: 'Cadangan untuk anda', ta: 'உங்களுக்கான பரிந்துரைகள்', zh: '为您推荐',
  },
  'rec.queueStatus': { en: 'Check queue status', ms: 'Semak status giliran', ta: 'வரிசை நிலையைப் பார்', zh: '查看排队状态' },
  'rec.joinQueue': { en: 'Join the queue for today', ms: 'Sertai giliran hari ini', ta: 'இன்றைய வரிசையில் சேர்', zh: '加入今天的排队' },
  'rec.reviewPermission': { en: 'Review a family permission request', ms: 'Semak permintaan kebenaran keluarga', ta: 'குடும்ப அனுமதி கோரிக்கையை மதிப்பிடு', zh: '查看家人权限请求' },
  'rec.familyReply': { en: "Listen to your family's reply", ms: 'Dengar balasan keluarga', ta: 'குடும்ப பதிலைக் கேள்', zh: '收听家人的回复' },
  'rec.continueStaff': { en: 'Continue talking to clinic staff', ms: 'Teruskan sembang dengan staf', ta: 'ஊழியருடன் உரையாடலைத் தொடர்', zh: '继续与诊所员工交谈' },
  'rec.findRoom': { en: 'Find your consultation room', ms: 'Cari bilik konsultasi anda', ta: 'உங்கள் அறையைக் கண்டுபிடி', zh: '找到您的诊室' },
  'rec.reviewCard': { en: 'Review your scanned appointment card', ms: 'Semak kad imbasan anda', ta: 'ஸ்கேன் செய்த அட்டையை மதிப்பிடு', zh: '查看扫描的预约卡' },

  // Receptionist interface
  'ai.enableVoice': { en: '🔊 Enable Voice Assistant', ms: '🔊 Aktifkan Pembantu Suara', ta: '🔊 குரல் உதவியாளரை இயக்கவும்', zh: '🔊 启用语音助手' },
  'ai.voiceTitle': { en: '🎤 Enable Voice Assistant', ms: '🎤 Aktifkan Pembantu Suara', ta: '🎤 குரல் உதவியாளரை இயக்கவும்', zh: '🎤 启用语音助手' },
  'ai.voiceExplain': {
    en: 'Tap the button below to activate voice. I will speak to you and listen to your voice. Your recordings are never stored. You can also type your message instead.',
    ms: 'Tekan butang di bawah untuk aktifkan suara. Saya akan bercakap dan mendengar suara anda. Rakaman anda tidak pernah disimpan. Anda juga boleh taip mesej.',
    ta: 'கீழே உள்ள பொத்தானை அழுத்தி குரலை இயக்கவும். நான் பேசுவேன், உங்கள் குரலைக் கேட்பேன். உங்கள் பதிவுகள் சேமிக்கப்படாது. நீங்கள் தட்டச்சு செய்யலாம்.',
    zh: '点击下面的按钮启用语音。我会和您说话并聆听您的声音。您的录音不会被保存。您也可以打字。',
  },
  'ai.diagnostics': { en: '🔧 Having audio problems? Run diagnostics', ms: '🔧 Masalah audio? Jalankan diagnostik', ta: '🔧 ஒலி பிரச்சனையா? பரிசோதனை செய்யுங்கள்', zh: '🔧 音频有问题？运行诊断' },
  'ai.conversation': { en: 'Conversation', ms: 'Perbualan', ta: 'உரையாடல்', zh: '对话' },
  'ai.typePlaceholder': { en: 'Or type your message here…', ms: 'Atau taip mesej anda di sini…', ta: 'அல்லது இங்கே உங்கள் செய்தியை தட்டச்சு செய்யுங்கள்…', zh: '或在此输入您的消息……' },
  'ai.send': { en: 'Send', ms: 'Hantar', ta: 'அனுப்பு', zh: '发送' },
  'ai.clear': { en: '🗑️ Clear conversation', ms: '🗑️ Kosongkan perbualan', ta: '🗑️ உரையாடலை அழிக்கவும்', zh: '🗑️ 清空对话' },
  'ai.requestHuman': { en: '🙋 Request human assistance', ms: '🙋 Minta bantuan manusia', ta: '🙋 மனித உதவி கோருங்கள்', zh: '🙋 请求人工协助' },
  'ai.voiceLanguage': { en: 'Voice language:', ms: 'Bahasa suara:', ta: 'குரல் மொழி:', zh: '语音语言：' },
  'ai.tapToSpeak': { en: '🎙️ Tap to speak', ms: '🎙️ Tekan untuk bercakap', ta: '🎙️ தட்டி பேசுங்கள்', zh: '🎙️ 点击说话' },
  'ai.emptyHint': {
    en: 'Press the microphone or type below.',
    ms: 'Tekan mikrofon atau taip di bawah.',
    ta: 'மைக்கையை அழுத்தவும் அல்லது கீழே தட்டச்சு செய்யுங்கள்.',
    zh: '按麦克风或在下方打字。',
  },

  // Scanner
  'scan.title': { en: 'Scan Appointment Card', ms: 'Imbas Kad Temu Janji', ta: 'முன்பதிவு அட்டையை ஸ்கேன் செய்யுங்கள்', zh: '扫描预约卡' },
  'scan.explain': {
    en: 'Take a photo of your appointment card. I will read the details for you — you can correct them before saving.',
    ms: 'Ambil foto kad temu janji anda. Saya akan baca butirannya — anda boleh betulkan sebelum simpan.',
    ta: 'உங்கள் முன்பதிவு அட்டையின் புகைப்படம் எடுங்கள். நான் விவரங்களைப் படிப்பேன் — சேமிப்பதற்கு முன் திருத்தலாம்.',
    zh: '拍摄您的预约卡。我会为您读取信息 — 保存前可以修改。',
  },
  'scan.camera': { en: '📷 Use camera', ms: '📷 Guna kamera', ta: '📷 கேமரா பயன்படுத்து', zh: '📷 使用相机' },
  'scan.upload': { en: '🖼️ Upload photo', ms: '🖼️ Muat naik foto', ta: '🖼️ புகைப்படம் பதிவேற்று', zh: '🖼️ 上传照片' },
  'scan.reading': { en: 'Reading the card…', ms: 'Membaca kad…', ta: 'அட்டையைப் படிக்கிறது…', zh: '正在读取卡片……' },
  'scan.review': { en: 'Please check these details before saving:', ms: 'Sila semak butiran ini sebelum simpan:', ta: 'சேமிப்பதற்கு முன் இந்த விவரங்களைச் சரிபார்க்கவும்:', zh: '保存前请核对以下信息：' },
  'scan.save': { en: '💾 Save appointment', ms: '💾 Simpan temu janji', ta: '💾 முன்பதிவை சேமிக்கவும்', zh: '💾 保存预约' },
  'scan.saved': { en: 'Saved to your scanned appointments.', ms: 'Disimpan ke senarai imbasan anda.', ta: 'உங்கள் ஸ்கேன் பட்டியலில் சேமிக்கப்பட்டது.', zh: '已保存到您的扫描记录。' },
  'scan.notACard': {
    en: 'This does not look like an appointment card. Please try again with a clearer photo.',
    ms: 'Ini bukan kad temu janji. Cuba lagi dengan foto yang lebih jelas.',
    ta: 'இது முன்பதிவு அட்டையாக தெரியவில்லை. தெளிவான புகைப்படத்துடன் மீண்டும் முயற்சிக்கவும்.',
    zh: '这看起来不是预约卡。请用更清晰的照片重试。',
  },

};

/** Translate a key into the given language (falls back to English, then the key). */
export function tFor(language) {
  const lang = LANGUAGES.some(([code]) => code === language) ? language : 'en';
  return (key) => (T[key]?.[lang] ?? T[key]?.en ?? key);
}

export default T;
