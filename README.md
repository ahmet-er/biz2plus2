# BİZ 2+2 — Firebase ile kendi sunucusuz uygulaman

Bu bağımsız kaynak kod sürümü, önceki tarayıcı içi prototipi Firebase Hosting + Firebase Authentication (e-posta/parola) + Cloud Firestore'a taşımak için hazırlanmıştır. Firebase Spark planı ile iki kişilik kullanımda ücretli sunucu gerektirmez; ücretsiz kotalar ve plan koşulları geçerlidir. Proje ve hesapların sahibi siz olursunuz.

## 1. Firebase Console

1. https://console.firebase.google.com/ adresinde kendi Google hesabınızla proje açın. Spark planıyla başlayın, Analytics'i bu uygulama için kapalı tutabilirsiniz.
2. Project settings > Your apps bölümünden Web app ekleyin. Verilen Web SDK config nesnesini `public/firebase-config.js` içindeki nesne ile değiştirin (export const ifadesini koruyun). Bu nesne istemci yapılandırmasıdır, güvenlik kurallarının yerine geçmez. Servis hesabı anahtarı, Admin SDK anahtarı, parola veya kullanıcı token'ı bu dosyada bulunmamalıdır.
3. Authentication > Sign-in method > Email/Password etkinleştirin. Email link seçeneği gerekli değil. Authentication > Users > Add user ile yalnızca iki hesabı tanımlayın; farklı ve güçlü parolalar seçin. Parola sıfırlama ekranı ilk giriş sayfasında vardır.
4. Users tablosundan her hesabın UID'sini kopyalayın. `firestore.rules` dosyasındaki `REPLACE_FIRST_UID` ve `REPLACE_SECOND_UID` ifadelerini **gerçek UID'lerle** değiştirin. UID, e-posta değildir. Bu dosyayı yanlış bırakmak erişimi engeller; açık kurallar kullanmayın.
5. Firestore Database > Create database > Standard edition bölümünde tercihen Avrupa'da bir konum seçin (konum daha sonra doğrudan değiştirilemez). Production mode ile başlatın. Kurulum bittikten sonra aşağıdaki deploy komutuyla güvenlik kuralları yayınlanır.
6. Authentication > Settings > Authorized domains altında Hosting sitenizin alan adını kontrol edin; gerekiyorsa ekleyin.

## 2. Bilgisayardan yayınla

ZIP'i açıp klasörün içine girin. Güncel Node.js LTS kurulu olsun.

```bash
npm install -g firebase-tools
firebase login
firebase projects:list
firebase deploy --project PROJE_ID --only hosting,firestore
```

`PROJE_ID` yerine Firebase Console'daki gerçek project ID'yi yazın. Proje adı değil ID. `firebase.json` hazır olduğundan yeniden `firebase init` çalıştırmanız gerekmez.

Hosting çıktısında genellikle `https://PROJE_ID.web.app` bulunur. Ücretsiz Firebase alt alan adı HTTPS ile gelir. Özel alan adı tamamen isteğe bağlı; alan adını ayrıca satın almak gerekir.

Sonraki UI güncellemesi:
```bash
firebase deploy --project PROJE_ID --only hosting
```

Yerel önizleme (gerçek Firebase proje yapılandırması kullanır, yani **gerçek bulut verisine yazabilir**):
```bash
firebase serve --project PROJE_ID --only hosting
```
Geliştirme verisini ayırmak istiyorsanız ayrı test projesi kullanın; üretim verisinin üzerinde test yapmayın.

## 3. İlk kullanım

- İki ayrı hesapla, tercihen iki farklı tarayıcı/profil veya cihazdan giriş yapın.
- İlk yetkili giriş 121 görevlik taslak envanteri bulutta otomatik başlatır. Görevler birlikte onaylana kadar aktif değildir.
- Ayarlar > Görünen isimler bölümünde kendi isimlerinizi kaydedin. Bu isimler bulutta özel kayıtta saklanır.
- Önceki prototipte veri girdiyseniz, orada Ayarlar > JSON yedeğini indir seçeneğini kullanın. Yeni uygulamada Ayarlar > Yedek yükle ile taşıyabilirsiniz. Orijinal iki kapasite anahtarına göre kişi rolleri eşlenir. Önce yeni bulut kaydından da yedek alın: yükleme **iki hesabın ortak verisini değiştirir**.
- Haftalık kapasiteyi ve onaylı görev sahiplerini beraber belirleyin. İki kullanıcı kendine ait hesabıyla aynı ortak panoyu kullanır.
- Çıkış yapmayı özellikle paylaşılan cihazlarda unutmayın. Telefonlarda tarayıcı üzerinden kullanılır; ana ekrana kısayol ekleme kullanılan tarayıcıya bağlıdır.

## 4. Kabul testi — yayına aldıktan sonra mutlaka

- İlk hesap: bir görev aktif et, sahip ata, kaydet. İkinci hesabın açık tarayıcısında aynı değişiklik görünmeli.
- İkinci hesap: görevi tamamla. İlk hesapta tamamlanma görünmeli.
- İki cihazda aynı anda değişiklik deneyin: güncel olmayan sürüm reddedilmelidir. Kaydetmediği düzenleme konusunda uyarı gösterilir; tekrar açıp düzenleyin.
- Çıkış sonrası ortak ekran görünmemeli; yeniden girişle kayıt korunmalı.
- Firebase Console'da geçici üçüncü test hesabı oluşturup erişim deneyin: yetki reddedilmeli. Test hesabını silin. Güvenlik kurallarını test etmek için Firebase Emulator Suite veya Firestore Rules Playground da kullanılabilir.
- JSON export/import ve parola sıfırlamayı doğrulayın; import işlemini gerçek kayıt yerine test projesinde deneyin.
- Authentication ve Firestore Usage panellerinde kotaları takip edin.

## 5. Mimari ve sınırlar

```text
İki cihaz -> Firebase Hosting (statik HTML/CSS/JS)
         -> Firebase Authentication (iki ayrı hesap)
         -> Cloud Firestore (households/biz22)
                 ^ yalnızca izinli iki UID
```

- SDK, resmi Firebase CDN'den sürüm 13.5.1 ile yüklenir. Node/CLI yalnızca yayınlamak için gerekir. Uygulamanın sunucuda çalışan bir Node servisi yoktur.
- İlk sürümde ortak durum tek Firestore dokümanındadır. Transaction + version alanı kayıp güncellemeleri önler (aynı anda yapılan ikinci değişikliğe yeniden deneme uyarısı). Başarıyla kaydedilen durum gerçek zamanlı dinlenir. İnternet yokken yazma veya çevrimdışı kuyruk garantisi yoktur.
- Firestore belge sınırı 1 MiB'dir. İstemci yaklaşık 700 kB JSON boyutunda kaydı durdurur; gerçek Firestore belge boyutu JSON'dan farklıdır. `state` için indeks muafiyeti vardır. Düzenli JSON yedeği alın. Geçmiş büyürse bir sonraki sürümde görevleri, tamamlamaları ve haftalık kararları ayrı koleksiyonlara bölün. Herhangi bir klinik sonuç, terapi günlüğü, parola veya özel mali belgeyi ortak alanda saklamayın.
- Statik Hosting dosyaları internetten okunabilir. Bu pakette şablon görevleri ve genel rol adları vardır; gerçek kullanıcı e-postası, gerçek kişi/pet adı, UID, kişisel kayıt veya Notion bağlantısını public klasörüne eklemeyin. UID'ler yalnızca rules dosyasına yazılır. Kayıt sayfası bulunmaması bir güvenlik sınırı değildir; Firestore UID izin listesi gerçek sınırdır.
- İki yetkili kullanıcı aynı ortak kayıt üzerinde okuma/yazma hakkına sahiptir, biri diğerinin onayını teknik olarak zorunlu kılan bir iş akışı yoktur. Ayrı özel defterler veya rol bazlı izinler bu sürümde yoktur. Otomatik bildirim, Excel/Notion eşitlemesi, arka uç audit log ve çevrimdışı PWA bu sürümde yoktur.
- Başlangıçta yedeklerinizi güvenli yerel bir klasörde, tercihen şifreli depolamada saklayın. `public/` altına yedek, kişisel veri, .env veya özel anahtar koymayın. Git reposunu private açın.
- Kaynak JavaScript sözdizimi ve dosya yapısı kontrol edilmiştir. Gerçek Firebase projesi ve kullanıcı hesapları olmadığı için canlı Auth, Firestore rules, transaction ve iki cihaz testi henüz yapılmamıştır. Kurulumdan sonra yukarıdaki kabul testini gerçekleştirin.

## Resmi dokümanlar

- https://firebase.google.com/pricing
- https://firebase.google.com/docs/hosting/quickstart
- https://firebase.google.com/docs/auth/web/password-auth
- https://firebase.google.com/docs/firestore/security/get-started
- https://firebase.google.com/docs/firestore/quotas
- https://firebase.google.com/docs/web/alt-setup
