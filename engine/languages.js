// The sales talk around a lure, in languages other than English. The patterns for
// English are in detector.js.
//
// How to write a phrase:
//   one space   one to three spaces
//   ~           any word ending, "komut~" finds "komutu" and "komutları"
//   …           a few words in between, on the same line
//   (a|b)       one of these, (a )? may be missing
// Capitals and accents do not matter: "çözüldü" also finds "Cozuldu".
//
// What the lists mean:
//   fix       it worked
//   same      same problem here
//   doubt     "is this safe". Counts when a question mark follows
//   run       verbs that ask you to run something. Counts next to a word from thing or place
//   thing     command, code, script
//   place     where you would type it (PowerShell, cmd and terminal are always included)
//   ask       complete requests, for verbs that are also English words
//   paste     verbs for pasting. Counts next to place
//   password  the word for password, and is: what may stand between it and the password
//   robot     "I am not a robot"
//   alert     poses as an urgent security alert
//   shield    virus scanners. Counts next to off
//   patched   "fixed version"
//   warn      warns about malware, or tells you not to run something
//   harmless  "not a virus"
export const LANGUAGES = {
  tr: {
    fix: ['düzeldi', 'çözüldü', 'çözdü', 'çözdüm', 'çözülür', 'çözülecek', 'düzelir', 'düzelecek', 'işe yaradı', '(sorun|hata|problem)~ … (gitti|giderildi|kayboldu|kalmadı)', '(bende|benim)~ … (çalıştı|oldu)', '(sorunu|hatayı|problemi)~ … (çözer|çözüyor|çözecek|çözen|düzeltir|düzeltiyor|düzeltecek|gideriyor|giderir)', '(çözmek|düzeltmek|gidermek) için'],
    same: ['aynı (sorun|hata|problem)~'], doubt: ['(güvenli|güvenilir|zararlı|virüs|gerçek|sahte) m(i|ı|u|ü)~'],
    run: ['çalıştır', 'çalıştırın', 'çalıştırınız', 'çalıştırıp', 'çalıştırman~', 'çalıştırmak', 'çalıştırmalısın~', 'girin', 'yazın', 'yazıp', 'kullanın', 'uygulayın', 'yürütün'],
    thing: ['komut~', 'kodu', 'kodları', 'betiği', 'scripti'],
    place: ['komut istemi~', 'komut satırı~', 'konsol~', 'terminal~', 'powershell~', 'çalıştır penceresi~'],
    ask: ['(bu|şu|aşağıdaki) (komutu|kodu|komutları|kodları)'],
    paste: ['yapıştır~'],
    password: ['şifre', 'şifresi', 'parola', 'parolası'],
    robot: ['ben robot değilim', 'robot olmadığınızı', 'insan olduğunuzu doğrula~'],
    alert: ['(şüpheli|olağan dışı|olağandışı|yetkisiz) (giriş|oturum|erişim|etkinlik)~', '(kritik|acil) güvenlik~', 'hesabınız~ … (askıya|kilitlen|kapatıl|silin)~', 'hemen güncelle~'],
    shield: ['antivirüs~', 'virüs program~', 'defender~', 'gerçek zamanlı koruma~'], off: ['kapat', 'kapatın', 'kapatıp', 'kapatman~', 'devre dışı'],
    patched: ['(düzeltilmiş|yamalı|yamalanmış|onarılmış|düzeltilen) (sürüm|versiyon|dosya|derleme|build|exe|zip)~'],
    warn: ['virüs~', 'zararlı', 'kötü amaçlı', 'dolandırıcı~', 'oltalama', 'truva atı', '(çalıştırmayın|indirmeyin|tıklamayın|yapıştırmayın|kurmayın)'],
    harmless: ['virüs (değil|yok|içermiyor|içermez)', 'zararlı (değil|yazılım değil|yazılım yok)'],
  },
  es: {
    fix: ['(me|nos) (funcionó|funciona|sirvió)', '(lo|se) (solucionó|resolvió|arregló|soluciona|resuelve|arregla)', '(solucionó|resolvió|arregló|corrigió|soluciona|resuelve|arregla|corrige) (el|este|ese|mi) (problema|error|fallo)',
      'solucionado', '(problema|error) resuelto'],
    same: ['mism(o|a) (problema|error|fallo)'], doubt: ['(es|será|son) (est~ |un )?(segur~|fiable~|confiable~|virus|malware|estafa|legítim~)'],
    run: ['ejecuta', 'ejecute', 'ejecuten', 'ejecutar', 'ejecútalo', 'corre', 'corra', 'abre', 'abra', 'escribe', 'escriba'],
    thing: ['comando~', 'código'], place: ['consola', 'símbolo del sistema', 'línea de comandos'],
    ask: ['(usa|use|utiliza|utilice|copia|copie) (este|el siguiente|estos) (comando|código)~'],
    paste: ['pega', 'pegue', 'peguen', 'pegar', 'pégalo'],
    password: ['contraseña', 'clave del (archivo|zip|rar)'], is: ['es'],
    robot: ['no soy un robot', 'verifi~ que (eres|es) (un )?humano'],
    alert: ['(inicio de sesión|acceso|actividad) (sospechos|inusual|no autorizad)~', '(vulnerabilidad|actualización|fallo) (crític~|de seguridad)', 'cuenta … (suspendida|bloqueada|eliminada)', 'actuali(za|ce) (inmediatamente|de inmediato)'],
    shield: ['antivirus', 'defender', 'protección en tiempo real'], off: ['desactiva', 'desactive', 'desactivar', 'desactivando', 'deshabilita~', 'apaga'],
    patched: ['(versión|compilación|archivo) (corregid|parchead|arreglad|modificad|crackead)~'],
    warn: ['malicios~', 'estafa', 'troyano', 'no (ejecut|descargu|instal|pegu)(es|en|e)', 'no hagas clic'],
    harmless: ['(no es|no tiene|sin|ningún) (un )?(virus|malware|troyano|malicios~)'],
  },
  pt: {
    fix: ['funcionou', 'resolveu', 'corrigiu', 'resolvido', '(isso|isto|esse|este) … (resolve|corrige|conserta)', '(problema|erro) (corrigido|sumiu)', 'deu certo'],
    same: ['mesmo (problema|erro)'], doubt: ['(é|são|será) (ist~ |ess~ |um )?(segur~|confiável|vírus|malware|golpe|legítim~)'],
    run: ['executem', 'executar', 'rodem', 'rodar', 'digite', 'digitem', 'insira', 'abra'],
    thing: ['comando~', 'código'], place: ['prompt de comando', 'linha de comando'],
    ask: ['(execute|rode|use|utilize|copie) (este|esse|esses|o seguinte|o) (comando|código)~', '(execute|rode|cole) (isso|isto) (no|na|em)'],
    paste: ['cole (isso|isto|este|esse|o|no|na)', 'colem', 'colar'],
    password: ['senha'],
    robot: ['não sou (um )?robô', 'verifique (se )?você é humano'],
    alert: ['(login|acesso|atividade) (suspeit|incomum|não autorizad)~', '(vulnerabilidade|atualização|falha) (crítica|de segurança)', 'conta … (suspensa|bloqueada|excluída)', 'atualize imediatamente'],
    shield: ['antivírus', 'defender', 'proteção em tempo real'], off: ['desative', 'desativar', 'desativando', 'desligue', 'desabilit~'],
    patched: ['(versão|compilação|arquivo) (corrigid|consertad|modificad|crackead)~'],
    warn: ['malicios~', 'golpe', 'não (execute|rode|baixe|clique|instale|cole)'],
    harmless: ['(não é|não tem|sem|nenhum) (um )?(vírus|malware|malicios~)'],
  },
  fr: {
    fix: ['résolu', 'a (tout |bien )?(réglé|corrigé|arrangé)', '(ça|cela|ceci) (a |m\'a )?(marche|marché|fonctionne|fonctionné|corrigé|réglé|résout|corrige|règle)', '(a|ai) (corrigé|réglé) (le|mon|ce|cette)', '(problème|erreur|bug) (corrigé|réglé|disparu)e?'],
    same: ['même (problème|erreur|souci|bug)'], doubt: ['(est|est-ce|est-il|est-elle) … (sûr~|fiable~|virus|malware|arnaque|légitime~)'],
    run: ['exécute', 'exécutez', 'exécuter', 'lancez', 'lancer', 'tapez', 'taper', 'entrez', 'saisissez', 'ouvrez'],
    thing: ['commandes?', 'le code', 'ce code'], place: ['invite de commandes?', 'ligne de commandes?'],
    ask: ['(utilise|utilisez|lance|tape|copiez) (cette|la) commande'],
    paste: ['collez', 'coller', 'colle', 'copiez'],
    password: ['mot de passe', 'mdp'], is: ['est'],
    robot: ['je ne suis pas un robot', 'vérifiez que vous êtes humain'],
    alert: ['(connexion|activité|accès) (suspect|inhabituel|non autorisé)~', '(faille|vulnérabilité|mise à jour) (critique|de sécurité)', 'compte … (suspendu|bloqué|supprimé)', 'mettez à jour immédiatement'],
    shield: ['antivirus', 'defender', 'protection en temps réel'], off: ['désactive', 'désactivez', 'désactiver', 'désactivant', 'coupez'],
    patched: ['(version|build|archive|fichier) (corrig|patch|répar|modifi|crack)ée?'],
    warn: ['maliciels?', 'malveillant~', 'arnaque', 'hameçonnage', 'cheval de troie', 'n\'(exécutez|installez) pas', 'ne (lancez|téléchargez|cliquez|collez) pas'],
    harmless: ['(pas|aucun|sans) (un |de )?(virus|malware)'],
  },
  de: {
    fix: ['(hat|haben) … (geholfen|geklappt|behoben|gelöst)', '(bei|für) mich? … (funktioniert|geholfen|geklappt)', 'funktioniert bei mir', '(läuft|lief|geht|ging) (es )?(jetzt|wieder|bei mir)', '(problem|fehler) … (behoben|gelöst|weg|verschwunden)', '(behebt|löst) (das|den|dieses)'],
    same: ['(gleiche|selbe|dasselbe|identische)~ (problem|fehler)'], doubt: ['(ist|sind) … (sicher|seriös|echt|virus|malware|betrug|schadsoftware)'],
    run: ['führe', 'führen sie', 'ausführen', 'ausführt', 'eingeben', 'gib', 'geben sie', 'starte', 'nutze', 'verwende', 'benutze'],
    thing: ['befehl~', 'kommando~', 'den code', 'diesen code', 'skript'], place: ['eingabeaufforderung', 'konsole', 'kommandozeile'],
    paste: ['einfügen', 'einfügt', 'füge', 'fügen sie'],
    password: ['passwort', 'kennwort', 'archivpasswort'], is: ['ist', 'lautet'],
    robot: ['ich bin kein roboter', 'dass (sie|du) (ein mensch|kein roboter)'],
    alert: ['(verdächtig|ungewöhnlich|unbefugt)~ (anmeldung|zugriff|aktivität|login)~', 'kritische~ (sicherheitslücke|schwachstelle|sicherheitsupdate|update)', 'konto … (gesperrt|gelöscht|eingeschränkt)', 'sofort aktualisieren'],
    shield: ['virenscanner', 'antivirus~', 'virenschutz', 'defender', 'echtzeitschutz'], off: ['deaktivier~', 'ausschalten', 'abschalten', 'schalte'],
    patched: ['(gepatcht|korrigiert|repariert|gefixt|modifiziert|gecrackt)~ (version|datei|fassung|build|exe|zip)'],
    warn: ['schadsoftware', 'schadcode', 'viren', 'trojaner', 'betrug', 'betrüger', 'bösartig~', 'nicht (ausführen|herunterladen|anklicken|installieren)'],
    harmless: ['(kein|keine|keinen|ohne) (virus|viren|trojaner|malware|schadsoftware)'],
  },
  it: {
    fix: ['risolto', '(ha|mi ha) (funzionato|sistemato)', '(funziona|funzionato) per me', 'risolve (il|questo)'],
    same: ['stesso (problema|errore)'], doubt: ['(è|sono) … (sicur~|affidabil~|virus|malware|truffa|legittim~)'],
    run: ['esegui', 'eseguite', 'esegua', 'eseguire', 'digita', 'digitate', 'inserisci', 'apri', 'aprite'],
    thing: ['comando', 'comandi', 'codice'], place: ['terminale', 'prompt dei comandi', 'riga di comando'],
    ask: ['(usa|usate|lancia|copia) (questo|il seguente) (comando|codice)'],
    paste: ['incolla', 'incollate', 'incollare', 'incollalo'],
    robot: ['non sono un robot'],
    alert: ['(accesso|attività) (sospett|insolit|non autorizzat)~', '(vulnerabilità|aggiornamento|falla) (critic~|di sicurezza)', 'account … (sospeso|bloccato|eliminato)'],
    shield: ['antivirus', 'defender', 'protezione in tempo reale'], off: ['disattiva', 'disattivate', 'disattivare', 'disabilita~'],
    patched: ['(versione|file) (corrett|patchat|modificat|sistemat|craccat)~'],
    warn: ['dannos~', 'truffa', 'malevol~', 'non (eseguire|eseguite|scaricare|scaricate|cliccare|installare)'],
    harmless: ['(non è|nessun|senza) (un )?(virus|malware)'],
  },
  pl: {
    fix: ['pomogło', 'zadziałało', 'u mnie … działa', 'działa u mnie', 'naprawiło', 'rozwiązało', 'rozwiązane', '(problem|błąd) … (rozwiązany|naprawiony|zniknął)'],
    same: ['(ten sam|taki sam) (problem|błąd)'], doubt: ['czy … (bezpieczn~|wirus~|legaln~|oszustw~|prawdziw~)'],
    run: ['uruchom', 'uruchomić', 'uruchomcie', 'wykonaj', 'wykonać', 'wpisz', 'wpisać', 'użyj', 'otwórz'],
    thing: ['poleceni~', 'komend~', 'skrypt', 'kod'], place: ['terminal~', 'wiersz~ poleceń', 'konsol~'],
    paste: ['wklej', 'wkleić', 'wklejcie'],
    password: ['hasło', 'hasło do (archiwum|pliku)'], is: ['to'],
    robot: ['nie jestem robotem'],
    alert: ['(podejrzan|nietypow|nieautoryzowan)~ (logowani|aktywnoś|dostęp)~', 'krytyczn~ (luk|aktualizacj|podatnoś)~', 'konto … (zablokowane|zawieszone|usunięte)'],
    shield: ['antywirus~', 'defender~'], off: ['wyłącz', 'wyłączyć', 'wyłączcie'],
    patched: ['(poprawion|naprawion|spatchowan|załatan|zmodyfikowan)~ (wersj|plik|build)~'],
    warn: ['wirus~', 'złośliw~', 'oszust~', 'nie (uruchamiaj|pobieraj|klikaj|instaluj|wklejaj)~'],
    harmless: ['(to nie|bez|nie ma|żaden) (wirus|malware|trojan)~'],
  },
  ru: {
    fix: ['помог', 'помогло', 'помогла', 'сработало', 'заработало', 'решено', 'решило', '(решил|исправил|решает|исправляет)~ … (проблем|ошибк)~', '(проблема|ошибка) … (решена|решилась|исчезла|пропала|ушла|исправлена)'],
    same: ['(такая|та) же (проблема|ошибка)'], doubt: ['(это|он|она|там) … (безопасно|вирус|скам|правда|троян)'],
    run: ['выполните', 'выполни', 'выполнить', 'запустите', 'запусти', 'запустить', 'введите', 'введи', 'используйте', 'откройте'],
    thing: ['команд~', 'код', 'скрипт'], place: ['терминал~', 'консол~', 'командн~ строк~', 'павершелл'],
    paste: ['вставьте', 'вставь', 'вставить'],
    password: ['пароль', 'пароль (от|к|на) архив~'],
    robot: ['я не робот', 'подтвердите, что вы (не робот|человек)'],
    alert: ['(подозрительн|несанкционированн)~ (вход|активност|доступ)~', 'критическ~ (уязвимост|обновлени)~', 'аккаунт … (заблокирован|удален|приостановлен)', 'срочно обновите'],
    shield: ['антивирус~', 'защитник~', 'defender'], off: ['отключите', 'отключи', 'отключить', 'выключите', 'выключить'],
    patched: ['(исправленн|пропатченн|патченн|взломанн)~ (верси|сборк|файл|билд)~'],
    warn: ['вирус~', 'троян~', 'скам~', 'вредонос~', 'стиллер~', 'мошенни~', 'фишинг~', 'не ведитесь', 'не (запускайте|выполняйте|скачивайте|переходите|вставляйте|устанавливайте)'],
    harmless: ['(не|нет) (вирус|троян|вредонос)~', '(вирус|троян)~ нет', 'без вирусов'],
  },
  uk: {
    fix: ['допомогло', 'допоміг', 'спрацювало', 'запрацювало', 'вирішено', 'вирішило', '(проблема|помилка) … (вирішена|зникла|виправлена)'],
    same: ['така ж (проблема|помилка)'], doubt: ['(це|він|там) … (безпечно|вірус|скам|троян)'],
    run: ['виконайте', 'виконати', 'запустіть', 'запустити', 'введіть', 'використайте', 'відкрийте'],
    thing: ['команд~', 'код', 'скрипт'], place: ['термінал~', 'консол~', 'командн~ рядк~'],
    paste: ['вставте', 'вставити'],
    robot: ['підтвердьте, що ви (не робот|людина)'],
    alert: ['підозріл~ (вхід|активніст)~', 'критичн~ (вразливіст|вразливост|оновленн)~'],
    shield: ['антивірус~', 'захисник~'], off: ['вимкніть', 'вимкнути'],
    patched: ['виправлен~ (версі|збірк|файл)~'],
    warn: ['вірус~', 'шкідлив~', 'шахра~', 'не (запускайте|виконуйте|завантажуйте|встановлюйте)'],
    harmless: ['не (вірус|шкідлив)~', 'вірусів немає'],
  },
  id: {
    fix: ['berhasil (di|untuk|buat) (saya|aku|gue)', '(di|punya) (saya|aku|gue) berhasil', 'sudah (teratasi|beres|diperbaiki)', '(masalah|error)~ … (teratasi|hilang|beres)', 'memperbaiki (masalah|error)~'],
    same: ['(masalah|error) yang sama'], doubt: ['(apakah|ini) … (aman|virus|penipuan|malware|asli)'],
    run: ['jalankan', 'jalanin', 'eksekusi', 'ketik', 'ketikkan', 'gunakan', 'masukkan', 'buka'],
    thing: ['perintah', 'kode', 'skrip'], place: ['konsol'],
    paste: ['tempel', 'tempelkan'],
    password: ['kata sandi', 'sandi', 'sandinya', 'passwordnya'], is: ['adalah'],
    robot: ['saya bukan robot'],
    alert: ['(login|aktivitas|akses) (mencurigakan|tidak sah|tidak biasa)', '(kerentanan|pembaruan|celah) (kritis|keamanan)', 'akun … (ditangguhkan|diblokir|dihapus)'],
    shield: ['antivirus', 'defender'], off: ['matikan', 'nonaktifkan'],
    patched: ['versi (perbaikan|(yang )?(sudah )?diperbaiki|patch|modifikasi)'],
    warn: ['berbahaya', 'penipuan', 'jangan (jalankan|unduh|klik|instal|tempel)'],
    harmless: ['bukan (virus|malware)', 'tidak berbahaya'],
  },
  // without its accents Vietnamese looks like English ("gõ" is "go")
  vi: {
    accents: true,
    fix: ['đã (sửa|khắc phục|giải quyết) (được|xong)', '(sửa|khắc phục|giải quyết) được (lỗi|vấn đề)', '(hoạt động|chạy) (được|tốt) (với|cho|trên máy) (tôi|mình)', 'hết lỗi', '(chạy|sửa|dùng) được rồi'],
    same: ['(cùng|cũng bị) (lỗi|vấn đề)'], doubt: ['(có|này) … (an toàn|virus|lừa đảo|mã độc)'],
    run: ['chạy', 'thực thi', 'nhập', 'gõ', 'sử dụng', 'dùng', 'mở'],
    thing: ['lệnh', 'đoạn mã'], place: ['dấu nhắc lệnh', 'cửa sổ lệnh'],
    paste: ['dán'],
    password: ['mật khẩu', 'mật khẩu giải nén'], is: ['là'],
    robot: ['tôi không phải (là )?(người máy|robot)'],
    alert: ['(đăng nhập|truy cập|hoạt động) (đáng ngờ|bất thường|trái phép)', 'lỗ hổng (nghiêm trọng|bảo mật)', 'tài khoản … bị (khóa|đình chỉ|xóa)'],
    shield: ['diệt virus', 'antivirus', 'defender'], off: ['tắt', 'vô hiệu hóa'],
    patched: ['(bản|phiên bản) (vá|đã vá|đã sửa|sửa lỗi)'],
    warn: ['mã độc', 'lừa đảo', 'độc hại', '(đừng|không nên) (chạy|tải|bấm|nhấp|cài|dán)'],
    harmless: ['không (phải|có) (là )?(virus|mã độc)'],
  },
  ar: {
    fix: ['(تم|لقد) (حل|إصلاح) (المشكلة|الخطأ)', '(حل|حلت|أصلح) … المشكلة', '(نجح|اشتغل|نفع) معي', '(حلها|حله|حلتها)'],
    same: ['نفس (المشكلة|الخطأ)'], doubt: ['هل … (آمن|فيروس|موثوق|احتيال|ضار)~'],
    run: ['شغل', 'شغّل', 'قم بتشغيل', 'نفذ', 'نفّذ', 'اكتب', 'أدخل', 'استخدم', 'افتح'],
    thing: ['الأمر', 'الأوامر', 'الكود', 'السكربت'], place: ['موجه الأوامر', 'الطرفية', 'التيرمنال'],
    paste: ['الصق', 'لصق', 'والصق', 'والصقه'],
    password: ['كلمة (المرور|السر)', 'الباسورد'], is: ['هي'],
    robot: ['أنا لست (روبوت|برنامج)~'],
    alert: ['(تسجيل دخول|نشاط|وصول) (مشبوه|غير مصرح|غير معتاد)~', 'ثغرة (خطيرة|أمنية|حرجة)', 'حسابك … (تعليق|حظر|حذف)~'],
    shield: ['مضاد الفيروسات', 'برنامج الحماية', 'defender'], off: ['عطل', 'عطّل', 'أوقف', 'إيقاف', 'تعطيل', 'بتعطيل'],
    patched: ['(نسخة|النسخة|إصدار|الإصدار) (معدل|مصحح|المعدل|المصحح)~'],
    warn: ['فيروس~', 'خبيث~', 'احتيال', 'لا (تشغل|تنفذ|تحمل|تضغط)~'],
    harmless: ['(ليس|لا يوجد|بدون) فيروس~'],
  },
  hi: {
    fix: ['(समस्या|प्रॉब्लम|एरर) … (हल|ठीक) (हो|हु)~', 'ठीक हो (गया|गई)', 'मेरे लिए काम (किया|कर)'],
    same: ['यही (समस्या|एरर|प्रॉब्लम)'], doubt: ['(क्या|यह|ये) … (सुरक्षित|वायरस|असली|सेफ)'],
    run: ['चलाएं', 'चलाएँ', 'चलाओ', 'रन करें', 'रन करो', 'डालें', 'टाइप करें', 'दर्ज करें', 'खोलें'],
    thing: ['कमांड', 'कोड', 'स्क्रिप्ट'], place: ['टर्मिनल', 'पावरशेल', 'कमांड प्रॉम्प्ट'],
    paste: ['पेस्ट करें', 'पेस्ट करो', 'पेस्ट कर'],
    password: ['पासवर्ड'], is: ['है'],
    robot: ['मैं रोबोट नहीं हूं', 'मैं रोबोट नहीं हूँ'],
    alert: ['संदिग्ध (लॉगिन|गतिविधि)', 'गंभीर (सुरक्षा|भेद्यता)~', 'तुरंत अपडेट करें'],
    shield: ['एंटीवायरस', 'डिफेंडर', 'defender'], off: ['बंद करें', 'बंद करो', 'बंद कर'],
    patched: ['(ठीक किया|पैच किया) … (वर्जन|संस्करण)'],
    warn: ['वायरस', 'मैलवेयर', 'खतरनाक', 'धोखा~', '(मत|न) (चलाएं|चलाओ|खोलें)'],
    harmless: ['वायरस नहीं'],
  },
  // these are written without spaces between words
  zh: {
    dense: true,
    fix: ['(解决|解決|修复|修復)了(?!(吗|嗎|没))', '已(解决|解決|修复|修復)', '(修|就)好了', '搞定了', '(对|對)我(有用|有效)', '(亲测|親測)(有效|可用)', '(可以|能|即可)(解决|解決|修复|修復)'],
    same: ['(同样|同樣|一样|一樣)的?(问题|問題|错误|錯誤)'], doubt: ['(安全|可信|病毒|木马|木馬|骗局|騙局|官方的?)(吗|嗎|么)', '(是不是|是否)(安全|病毒|木马|木馬|骗局|騙局)'],
    run: ['(运行|運行|执行|執行|输入|輸入|打开|打開|開啟)'],
    thing: ['命令', '指令', '代码', '代碼', '程式碼', '脚本', '腳本'], place: ['终端', '終端', '命令行', '命令提示符', '控制台'],
    ask: ['(运行|運行|执行|執行) ?:'],
    paste: ['粘贴', '貼上', '粘貼', '黏贴', '(贴|貼)(到|在|进|進)'],
    password: ['(?<!默认|默認|预设|登录|登陆|登錄|登入|初始|用户|帐号|账号|数据库|管理员?|后台|root|admin)(密码|密碼)', '解压码', '解壓碼'], is: ['是', '为', '為'],
    robot: ['我不是(机器人|機器人)', '(确认|確認|验证|驗證)(您|你)(是|不是)(真人|人类|人類|机器人|機器人)'],
    alert: ['(异常|異常|可疑|未经授权的?)(登录|登入|登陆|活动|活動|访问)', '(严重|嚴重|高危|紧急|緊急)(安全)?(漏洞|更新)', '(账号|账户|帳號|帳戶)(已|将|將)?被(封|锁|鎖|停用|删除|冻结)', '立即(更新|升级|升級)'],
    shield: ['杀毒软件', '殺毒軟體', '防毒軟體', '防毒软件', 'defender', '实时保护', '即時保護'], off: ['关闭', '關閉', '禁用', '停用', '关掉', '關掉'],
    patched: ['(修复|修復|修正|补丁|破解|修改)版', '(修复|修復|修正|修改)(后|後|过|過)的?(版本|文件|安装包)'],
    warn: ['(?<!杀|防|殺)病毒', '木马', '木馬', '恶意', '惡意', '骗', '騙', '钓鱼', '釣魚', '(不要|别|勿|切勿)(运行|運行|执行|執行|点击|點擊|下载|下載)'],
    harmless: ['(不是|没有|沒有|无|無) ?(恶意|惡意|病毒|木马|木馬)'],
  },
  ja: {
    dense: true,
    fix: ['(直|治)(った|りました)', '解決(しました|した|できました|します|できます)', 'うまくいきました', '(動く|直る)ようになりました'],
    same: ['同じ(問題|エラー|症状|現象)'], doubt: ['(安全|ウイルス|マルウェア|詐欺|公式)(です|でしょう|なの)?か'],
    run: ['実行(して|する|すれば|すると)', '入力(して|する|すれば)', '開いて'],
    thing: ['コマンド', 'コード', 'スクリプト'], place: ['ターミナル', 'コマンドプロンプト', 'コンソール', 'パワーシェル'],
    paste: ['(貼り付け|貼付け|ペースト)(?!(ない|しない))', 'コピペ'],
    password: ['(?<!初期|ログイン|管理者|既定の|デフォルト)パスワード'], is: ['は'],
    robot: ['(私は)?ロボットではありません', '人間であることを(確認|証明)'],
    alert: ['不(審|正)な(ログイン|アクセス|アクティビティ)', '(緊急|重大)(の|な)?(セキュリティ)?(アップデート|更新|脆弱性)', 'アカウントが(停止|ロック|削除)'],
    shield: ['ウイルス対策', 'アンチウイルス', 'defender', 'セキュリティソフト', 'リアルタイム保護'], off: ['無効', 'オフに', '停止し'],
    patched: ['修正版', 'パッチ版', 'パッチ済み', '改造版'],
    warn: ['(?<!アンチ)ウイルス(?!対策)', 'マルウェア', '詐欺', 'トロイの木馬', '悪意', 'フィッシング', '(実行|クリック|ダウンロード|インストール)しないで'],
    harmless: ['(ウイルス|マルウェア)(では|じゃ)(ない|ありません|なく)'],
  },
  ko: {
    dense: true,
    fix: ['해결(됐|되었|됨|했|됩니다|되네|돼요)', '고쳐졌', '고쳤', '잘 (됩니다|되네요|돼요)'],
    same: ['(같은|동일한) (문제|오류|에러|증상)'], doubt: ['(안전한가|안전한 ?거|바이러스인가|악성코드인가|믿어도)'],
    run: ['실행 ?(하세요|하시|해 ?보|해 ?주|하면|하고)', '입력 ?(하세요|하시|해 ?보|해 ?주|하면|하고)', '사용하세요', '열고'],
    thing: ['명령', '코드', '스크립트'], place: ['터미널', '명령 ?프롬프트', '파워(셸|쉘)', '콘솔'],
    paste: ['붙여 ?넣(?!지)', '복붙'],
    password: ['(?<!초기 ?|로그인 ?|기본 ?|관리자 ?)(비밀번호|비번|암호)'], is: ['는', '은'],
    robot: ['로봇이 아닙니다', '사람인지 확인'],
    alert: ['(의심스러운|비정상적인|무단) (로그인|활동|접근)', '(긴급|심각한|치명적인) (보안 ?)?(업데이트|패치|취약점)', '계정이 … (정지|잠금|삭제)'],
    shield: ['백신', '디펜더', '실시간 보호', 'defender'], off: ['끄', '비활성화', '중지'],
    patched: ['(수정|패치)(된|한)? ?(버전|버젼|파일|빌드)', '패치판'],
    warn: ['(?<!안티)바이러스', '악성', '멀웨어', '피싱', '트로이', '사기(입니다|예요|꾼|글)', '(실행|클릭|다운로드|설치)하지 ?마'],
    harmless: ['(바이러스|악성 ?코드|악성)(가|는|은)? ?(아니|아닙|없)'],
  },
};

/** Drops accents and capitals. Keeps ё, が and 한 usable, since the phrases go through it too. */
const bare = (s) => s.replace(/[‘’]/g, "'").normalize('NFD').replace(/[\u0300-\u036f]/g, '').normalize('NFC')
  .replace(/ı/g, 'i').replace(/ł/g, 'l').replace(/đ/g, 'd').replace(/ß/g, 'ss');

const START = '(?<![\\p{L}\\p{M}\\p{N}_])';
const END = '(?![\\p{L}\\p{M}\\p{N}_])';
const ANYWHERE = ['powershell', 'cmd', 'terminal'];

function compile(language) {
  const { dense, accents } = language;
  const gap = `[^\\n]{0,${dense ? 15 : 40}}?`;
  const any = (key, extra = []) => {
    const list = [...(language[key] ?? []), ...(language[key] ? extra : [])]
      .map((p) => (accents ? p.replace(/[‘’]/g, "'") : bare(p)).replace(/\((?!\?)/g, '(?:')
        .replace(/ … /g, `\\s${gap}(?<!\\S)`).replace(/ (?!\?)/g, '\\s{1,3}').replace(/~/g, '[\\p{L}\\p{M}]{0,12}'));
    return list.length ? (dense ? `(?:${list.join('|')})` : `${START}(?:${list.join('|')})${END}`) : null;
  };
  const near = (a, b) => (a && b ? `${a}${gap}${b}|${b}${gap}${a}` : null);
  const run = any('run');
  const paste = any('paste');
  const place = any('place', ANYWHERE);
  const password = any('password');
  const is = (language.is ?? []).map((w) => (accents ? w : bare(w))).join('|');
  return {
    fix: any('fix'), same: any('same'),
    doubt: language.doubt && `${any('doubt')}[^\\n]{0,30}?${dense ? '(?:[?？。]|$)' : '[?？؟]'}`,
    run: [near(run, any('thing')), near(run, place), near(paste, any('thing')), any('ask')].filter(Boolean).join('|'),
    paste: near(paste, place),
    // a password that starts with $ or < is a placeholder
    password: password && `${password}\\s{0,3}(?::|-\\s${is ? `|(?:${is})${dense ? '' : '\\s'}\\s{0,3}:?` : ''})[\\s*_\`]{0,4}(?![!$<{(*[])\\S`,
    robot: any('robot'), alert: any('alert'), off: near(any('off'), any('shield')),
    patched: any('patched'), warn: any('warn'), harmless: any('harmless'),
  };
}

function build() {
  const groups = { accents: {}, bare: {} };
  for (const language of Object.values(LANGUAGES)) {
    const group = groups[language.accents ? 'accents' : 'bare'];
    for (const [key, source] of Object.entries(compile(language))) if (source) (group[key] ??= []).push(source);
  }
  for (const group of Object.values(groups)) for (const key of Object.keys(group)) group[key] = new RegExp(group[key].join('|'), 'u');
  return groups;
}
const PATTERNS = build();

const WARNING = Object.fromEntries(Object.entries(PATTERNS).map(([group, p]) => [group, new RegExp(p.warn, 'gu')]));

/** Does the text say this in one of the languages above? `what` is fix, run, paste and so on. */
export function says(what, text) {
  // "do not run this command" is not a request to run it
  const request = what === 'run' || what === 'paste';
  const found = (group, t) => PATTERNS[group][what].test(request ? t.replace(WARNING[group], ' ') : t);
  const lower = text.toLowerCase();
  return found('accents', lower) || found('bare', bare(lower));
}
