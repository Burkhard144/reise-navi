package de.reisenavi.app

import android.Manifest
import android.annotation.SuppressLint
import android.app.ActivityOptions
import android.content.ActivityNotFoundException
import android.content.ComponentName
import android.content.ContentValues
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.PackageManager
import android.graphics.Rect
import android.media.AudioAttributes
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Environment
import android.os.SystemClock
import android.provider.MediaStore
import android.speech.tts.TextToSpeech
import android.speech.RecognitionListener
import android.speech.RecognizerIntent
import android.speech.SpeechRecognizer
import android.view.WindowManager
import android.webkit.GeolocationPermissions
import android.webkit.JavascriptInterface
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.Toast
import androidx.activity.OnBackPressedCallback
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AppCompatActivity
import androidx.core.content.ContextCompat
import androidx.core.content.FileProvider
import androidx.webkit.WebViewAssetLoader
import java.io.File
import java.io.FileOutputStream
import java.util.Locale
import org.json.JSONObject

/**
 * Reise Navi – die Web-App läuft in einer eingebauten Web-Ansicht.
 * Android übernimmt: Standort, Sprachansagen (Navigations-Audiokanal), Bildschirm an,
 * Dateien speichern/teilen/öffnen und das Starten anderer Apps (park4night, Search for Sites …).
 */
class MainActivity : AppCompatActivity(), TextToSpeech.OnInitListener {

    lateinit var web: WebView
    private var tts: TextToSpeech? = null
    private var ttsReady = false
    private var geoCallback: GeolocationPermissions.Callback? = null
    private var geoOrigin: String? = null
    private var fileCallback: ValueCallback<Array<Uri>>? = null
    private var lastBack = 0L
    @Volatile private var pendingTarget: String? = null
    /** Sprache der App (aus i18n.js über setLang), z. B. "en-GB" – für Vorlesen und eigene Meldungen */
    @Volatile private var appLang = "de-DE"
    private var recog: SpeechRecognizer? = null
    private val micLauncher = registerForActivityResult(ActivityResultContracts.RequestPermission()) { ok ->
        if (ok) startListening() else jsVoice(null, "Mikrofon nicht erlaubt")
    }

    private val fileLauncher = registerForActivityResult(ActivityResultContracts.StartActivityForResult()) { r ->
        val cb = fileCallback
        fileCallback = null
        cb?.onReceiveValue(WebChromeClient.FileChooserParams.parseResult(r.resultCode, r.data))
    }

    private val locLauncher = registerForActivityResult(ActivityResultContracts.RequestMultiplePermissions()) { res ->
        val ok = res.values.any { it }
        geoCallback?.invoke(geoOrigin, ok, false)
        geoCallback = null
        if (!ok) toast("Ohne Standortfreigabe kann das Navi nicht führen")
    }

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)

        web = WebView(this)
        setContentView(web)

        val loader = WebViewAssetLoader.Builder()
            .addPathHandler("/assets/", WebViewAssetLoader.AssetsPathHandler(this))
            .build()

        web.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            databaseEnabled = true
            setGeolocationEnabled(true)
            mediaPlaybackRequiresUserGesture = false
            allowFileAccess = false
            allowContentAccess = true
            setSupportMultipleWindows(false)
            textZoom = 100
            // eigene Kennung, damit FOSSGIS und die anderen freien Dienste die App erkennen (Nutzungsbedingungen)
            userAgentString = "$userAgentString ReiseNavi/${appVersion()} (+mailto:reise-navi@mail.de)"
        }
        web.addJavascriptInterface(NaviBridge(), "AndroidBridge")

        web.webViewClient = object : WebViewClient() {
            override fun shouldInterceptRequest(view: WebView, req: WebResourceRequest): WebResourceResponse? {
                // Regenradar-Bilder selbst laden: der Dienst sendet keine Freigabe (CORS), die die Karte verlangt
                if (req.url.host == "tilecache.rainviewer.com" && req.method == "GET") return proxyImage(req.url.toString())
                return loader.shouldInterceptRequest(req.url)
            }

            override fun shouldOverrideUrlLoading(view: WebView, req: WebResourceRequest): Boolean {
                val u = req.url
                if (u.host == "appassets.androidplatform.net") return false
                openExternal(u.toString())
                return true
            }
        }

        web.webChromeClient = object : WebChromeClient() {
            override fun onGeolocationPermissionsShowPrompt(origin: String, callback: GeolocationPermissions.Callback) {
                val fine = ContextCompat.checkSelfPermission(this@MainActivity, Manifest.permission.ACCESS_FINE_LOCATION)
                if (fine == PackageManager.PERMISSION_GRANTED) {
                    callback.invoke(origin, true, false)
                } else {
                    geoOrigin = origin
                    geoCallback = callback
                    locLauncher.launch(arrayOf(Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION))
                }
            }

            override fun onShowFileChooser(view: WebView, callback: ValueCallback<Array<Uri>>, params: FileChooserParams): Boolean {
                fileCallback?.onReceiveValue(null)
                fileCallback = callback
                val i = Intent(Intent.ACTION_GET_CONTENT).apply {
                    addCategory(Intent.CATEGORY_OPENABLE)
                    type = "*/*"
                    if (params.mode == FileChooserParams.MODE_OPEN_MULTIPLE) putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true)
                }
                return try {
                    fileLauncher.launch(Intent.createChooser(i, tx("Datei wählen")))
                    true
                } catch (e: Exception) {
                    fileCallback = null
                    false
                }
            }
        }

        // Zurück-Taste: zweimal drücken zum Beenden (damit die Navigation nicht versehentlich endet)
        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                val now = SystemClock.elapsedRealtime()
                if (now - lastBack < 2000) {
                    finish()
                } else {
                    lastBack = now
                    toast("Zum Beenden nochmal zurück drücken")
                }
            }
        })

        tts = TextToSpeech(this, this)
        // Nach einem Update den Zwischenspeicher der Web-Ansicht leeren, damit sicher die neue App-Seite geladen wird
        val ver = appVersion()
        val prefs = getSharedPreferences("navi", MODE_PRIVATE)
        if (prefs.getString("ver", "") != ver) {
            web.clearCache(true)
            prefs.edit().putString("ver", ver).apply()
        }
        takeTarget(intent)
        web.loadUrl("https://appassets.androidplatform.net/assets/www/index.html?v=" + ver)
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        if (takeTarget(intent)) web.evaluateJavascript("window.naviTakeExternal && window.naviTakeExternal()", null)
    }

    /** Startbildschirm-Kurzbefehl „Nach Hause“: reisenavi://home (andere Ziele aus fremden Apps nimmt Reise Navi nicht an) */
    private fun takeTarget(i: Intent?): Boolean {
        val u = i?.data ?: return false
        if (i.action != Intent.ACTION_VIEW || u.scheme != "reisenavi" || u.host != "home") return false
        pendingTarget = JSONObject().put("home", true).toString()
        i.data = null
        return true
    }


    // ---------- Sprachbefehle (Android-Spracherkennung, Deutsch) ----------
    private fun jsVoice(text: String?, err: String?): Unit = runOnUiThread {
        val t = if (text == null) "null" else JSONObject.quote(text)
        val e = if (err == null) "null" else JSONObject.quote(err)
        web.evaluateJavascript("window.naviVoice && window.naviVoice($t, $e)", null)
    }
    private fun jsVoiceState(st: String): Unit = runOnUiThread { web.evaluateJavascript("window.naviVoiceState && window.naviVoiceState('$st')", null) }
    private fun recIntent(): Intent = Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH).apply {
        putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
        // Sprachbefehle gibt es bisher nur auf Deutsch – deshalb hört die Spracherkennung immer Deutsch
        putExtra(RecognizerIntent.EXTRA_LANGUAGE, "de-DE")
        putExtra(RecognizerIntent.EXTRA_LANGUAGE_PREFERENCE, "de-DE")
        putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 3)
            }

    /** Google-Spracherkennung (Dienst der Google-App), falls vorhanden */
    private fun googleRecognizer(): ComponentName? {
        val cn = ComponentName("com.google.android.googlequicksearchbox", "com.google.android.voicesearch.serviceapi.GoogleRecognitionService")
        return try {
            val svc = Intent(android.speech.RecognitionService.SERVICE_INTERFACE).setComponent(cn)
            if (packageManager.queryIntentServices(svc, 0).isNotEmpty()) cn else null
        } catch (_: Exception) { null }
    }

    // Nacheinander probieren, alles im Hintergrund ohne fremdes Fenster:
    // 1. Google-Dienst  2. Erkennung auf dem Gerät (Android 12+)  3. Standard-Dienst des Handys
    private var recTry = 0
    private val recErr = mutableListOf<String>()
    private fun recCandidates(): List<Pair<String, () -> SpeechRecognizer?>> {
        val l = mutableListOf<Pair<String, () -> SpeechRecognizer?>>()
        googleRecognizer()?.let { cn -> l.add("Google" to { SpeechRecognizer.createSpeechRecognizer(this, cn) }) }
        if (Build.VERSION.SDK_INT >= 31) {
            try { if (SpeechRecognizer.isOnDeviceRecognitionAvailable(this)) l.add("Gerät" to { SpeechRecognizer.createOnDeviceSpeechRecognizer(this) }) } catch (_: Exception) {}
        }
        if (SpeechRecognizer.isRecognitionAvailable(this)) l.add("Standard" to { SpeechRecognizer.createSpeechRecognizer(this) })
        return l
    }

    fun startListening(): Unit = runOnUiThread {
        if (ContextCompat.checkSelfPermission(this, Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
            micLauncher.launch(Manifest.permission.RECORD_AUDIO); return@runOnUiThread
        }
        try { tts?.stop() } catch (_: Exception) {}
        recTry = 0; recErr.clear()
        tryNextRecognizer()
    }

    private fun tryNextRecognizer(): Unit = runOnUiThread {
        try { recog?.destroy() } catch (_: Exception) {}
        recog = null
        val cands = recCandidates()
        if (recTry >= cands.size) {
            jsVoice(null, if (cands.isEmpty()) "Keine Spracherkennung auf diesem Handy gefunden" else "Spracherkennung klappt gerade nicht (" + recErr.joinToString(", ") + ")")
            return@runOnUiThread
        }
        val (label, make) = cands[recTry++]
        val r = try { make() } catch (_: Exception) { null }
        if (r == null) { recErr.add("$label: nicht startbar"); tryNextRecognizer(); return@runOnUiThread }
        recog = r
        r.setRecognitionListener(object : RecognitionListener {
            override fun onReadyForSpeech(p: Bundle?) { jsVoiceState("listen") }
            override fun onBeginningOfSpeech() {}
            override fun onRmsChanged(v: Float) {}
            override fun onBufferReceived(b: ByteArray?) {}
            override fun onEndOfSpeech() { jsVoiceState("think") }
            override fun onError(code: Int) {
                when (code) {
                    SpeechRecognizer.ERROR_NO_MATCH, SpeechRecognizer.ERROR_SPEECH_TIMEOUT -> jsVoice(null, "Nichts verstanden")
                    SpeechRecognizer.ERROR_NETWORK, SpeechRecognizer.ERROR_NETWORK_TIMEOUT -> jsVoice(null, "Kein Netz für die Spracherkennung")
                    SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS -> jsVoice(null, "Mikrofon nicht erlaubt")
                    else -> {   // z. B. 5 (Client), 8 (beschäftigt), 11–13 (Dienst/Sprache): nächsten Dienst probieren
                        recErr.add("$label: Fehler $code")
                        web.postDelayed({ tryNextRecognizer() }, 250)
                    }
                }
            }
            override fun onResults(b: Bundle?) {
                val l = b?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)
                jsVoice(l?.joinToString("\n") ?: "", null)
            }
            override fun onPartialResults(b: Bundle?) {}
            override fun onEvent(t: Int, b: Bundle?) {}
        })
        // kurz warten, damit der Dienst sauber verbunden ist (sonst oft Fehler 5)
        web.postDelayed({ try { r.startListening(recIntent()) } catch (e: Exception) { recErr.add("$label: Startfehler"); tryNextRecognizer() } }, 120)
    }

    /** Stimme für eine Sprache wählen ("de", "en", "fr-FR" …; leer = Sprache der App); fehlt sie, Englisch, dann Deutsch */
    private fun setTtsLang(lang: String?): Boolean {
        val t = tts ?: return false
        val tag = if (lang.isNullOrBlank()) appLang else lang
        val loc = when {
            tag.startsWith("de") && tag.length <= 2 -> Locale.GERMANY
            tag == "en" -> Locale.UK
            tag == "nb" || tag == "no" -> Locale.forLanguageTag("nb-NO")
            else -> Locale.forLanguageTag(tag)
        }
        val r = t.setLanguage(loc)
        if (r == TextToSpeech.LANG_MISSING_DATA || r == TextToSpeech.LANG_NOT_SUPPORTED) {
            if (t.setLanguage(Locale.UK) < 0) t.setLanguage(Locale.GERMANY)
            return false
        }
        return true
    }

    override fun onInit(status: Int) {
        if (status == TextToSpeech.SUCCESS) {
            setTtsLang(null)
            tts?.setAudioAttributes(
                AudioAttributes.Builder()
                    .setUsage(AudioAttributes.USAGE_ASSISTANCE_NAVIGATION_GUIDANCE)
                    .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
                    .build()
            )
            ttsReady = true
        }
    }

    override fun onDestroy() {
        try { recog?.destroy() } catch (_: Exception) {}
        tts?.stop()
        tts?.shutdown()
        web.destroy()
        super.onDestroy()
    }

    /** Startet eine fremde App; auf Wunsch als schwebendes Fenster (rechte Bildhälfte), falls das System es erlaubt */
    private fun start(i: Intent, floating: Boolean) = runOnUiThread {
        if (floating) {
            try {
                val m = resources.displayMetrics
                val w = m.widthPixels; val h = m.heightPixels
                val r = if (w > h) Rect(w / 2, h / 12, w - w / 40, h - h / 12)
                        else Rect(w / 14, h / 3, w - w / 14, h - h / 16)
                val o = ActivityOptions.makeBasic().setLaunchBounds(r)
                try {   // freies Fenster anfordern (nicht öffentliche Android-Funktion, bei Xiaomi oft vorhanden)
                    ActivityOptions::class.java.getMethod("setLaunchWindowingMode", Int::class.javaPrimitiveType).invoke(o, 5)
                } catch (_: Throwable) {}
                startActivity(i, o.toBundle())
                return@runOnUiThread
            } catch (_: Throwable) {}
        }
        try { startActivity(i) } catch (_: Exception) { toast("App lässt sich nicht öffnen") }
    }

    fun appVersion(): String = try {
        packageManager.getPackageInfo(packageName, 0).versionName ?: ""
    } catch (_: Exception) { "" }

    /** Lädt ein Bild aus dem Netz und gibt es mit Freigabe für die Web-Seite zurück */
    private fun proxyImage(url: String): WebResourceResponse? = try {
        val c = java.net.URL(url).openConnection() as java.net.HttpURLConnection
        c.connectTimeout = 10000; c.readTimeout = 15000
        c.setRequestProperty("User-Agent", "ReiseNavi/" + appVersion() + " (+mailto:reise-navi@mail.de)")
        val code = c.responseCode
        val body = (if (code in 200..299) c.inputStream else c.errorStream)?.use { it.readBytes() } ?: ByteArray(0)
        val type = c.contentType?.substringBefore(';') ?: "image/png"
        val reason = c.responseMessage?.takeIf { it.isNotBlank() } ?: (if (code in 200..299) "OK" else "Error")
        c.disconnect()
        WebResourceResponse(type, null, code, reason,
            mapOf("Access-Control-Allow-Origin" to "*", "Cache-Control" to "public, max-age=600"),
            java.io.ByteArrayInputStream(body))
    } catch (e: Exception) { null }

    // Eigene Meldungen der App in der Sprache der App (die Weboberfläche übersetzt i18n.js)
    private val txKeys = listOf("Ohne Standortfreigabe kann das Navi nicht führen", "Datei wählen", "Zum Beenden nochmal zurück drücken", "App lässt sich nicht öffnen", "Keine passende App gefunden", "Öffnen nicht möglich", "Route teilen", "Teilen nicht möglich", "Teilen", "Teilen ist nicht möglich")
    private val txL = mapOf(
        "en" to listOf("Without location permission the navigation cannot guide you", "Choose file", "Press back again to exit", "The app cannot be opened", "No suitable app found", "Opening is not possible", "Share route", "Sharing is not possible", "Share", "Sharing is not possible"),
        "nl" to listOf("Zonder locatietoestemming kan de navigatie je niet leiden", "Bestand kiezen", "Druk nogmaals op terug om af te sluiten", "De app kan niet worden geopend", "Geen geschikte app gevonden", "Openen is niet mogelijk", "Route delen", "Delen is niet mogelijk", "Delen", "Delen is niet mogelijk"),
        "fr" to listOf("Sans autorisation de localisation, la navigation ne peut pas vous guider", "Choisir un fichier", "Appuyez encore sur retour pour quitter", "Impossible d'ouvrir l'appli", "Aucune appli adaptée trouvée", "Ouverture impossible", "Partager l'itinéraire", "Partage impossible", "Partager", "Partage impossible"),
        "da" to listOf("Uden placeringstilladelse kan navigationen ikke vise vej", "Vælg fil", "Tryk tilbage igen for at afslutte", "Appen kan ikke åbnes", "Ingen passende app fundet", "Åbning er ikke mulig", "Del rute", "Deling er ikke mulig", "Del", "Deling er ikke mulig"),
        "it" to listOf("Senza autorizzazione alla posizione il navigatore non può guidarti", "Scegli file", "Premi di nuovo indietro per uscire", "Impossibile aprire l'app", "Nessuna app adatta trovata", "Apertura non possibile", "Condividi percorso", "Condivisione non possibile", "Condividi", "Condivisione non possibile"),
        "sv" to listOf("Utan platsbehörighet kan navigeringen inte visa vägen", "Välj fil", "Tryck tillbaka igen för att avsluta", "Appen kan inte öppnas", "Ingen lämplig app hittades", "Det går inte att öppna", "Dela rutt", "Det går inte att dela", "Dela", "Det går inte att dela"),
        "nb" to listOf("Uten posisjonstillatelse kan navigasjonen ikke vise vei", "Velg fil", "Trykk tilbake igjen for å avslutte", "Appen kan ikke åpnes", "Fant ingen passende app", "Åpning er ikke mulig", "Del rute", "Deling er ikke mulig", "Del", "Deling er ikke mulig"),
        "es" to listOf("Sin permiso de ubicación la navegación no puede guiarte", "Elegir archivo", "Pulsa atrás otra vez para salir", "No se puede abrir la app", "No se encontró ninguna app adecuada", "No se puede abrir", "Compartir ruta", "No se puede compartir", "Compartir", "No se puede compartir"),
        "pt" to listOf("Sem permissão de localização a navegação não te pode guiar", "Escolher ficheiro", "Prime voltar outra vez para sair", "Não é possível abrir a app", "Nenhuma app adequada encontrada", "Não é possível abrir", "Partilhar rota", "Não é possível partilhar", "Partilhar", "Não é possível partilhar"),
        "fi" to listOf("Ilman sijaintilupaa navigointi ei voi opastaa sinua", "Valitse tiedosto", "Paina takaisin uudelleen poistuaksesi", "Sovellusta ei voi avata", "Sopivaa sovellusta ei löytynyt", "Avaaminen ei onnistu", "Jaa reitti", "Jakaminen ei onnistu", "Jaa", "Jakaminen ei onnistu"),
        "hr" to listOf("Bez dopuštenja za lokaciju navigacija te ne može voditi", "Odaberi datoteku", "Pritisni natrag još jednom za izlaz", "Aplikacija se ne može otvoriti", "Nije pronađena odgovarajuća aplikacija", "Otvaranje nije moguće", "Podijeli rutu", "Dijeljenje nije moguće", "Podijeli", "Dijeljenje nije moguće"),
        "pl" to listOf("Bez zgody na lokalizację nawigacja nie może cię prowadzić", "Wybierz plik", "Naciśnij wstecz jeszcze raz, aby wyjść", "Nie można otworzyć aplikacji", "Nie znaleziono odpowiedniej aplikacji", "Otwarcie nie jest możliwe", "Udostępnij trasę", "Udostępnianie nie jest możliwe", "Udostępnij", "Udostępnianie nie jest możliwe"),
        "cs" to listOf("Bez povolení polohy tě navigace nemůže vést", "Vybrat soubor", "Pro ukončení stiskni znovu zpět", "Aplikaci nelze otevřít", "Nebyla nalezena vhodná aplikace", "Otevření není možné", "Sdílet trasu", "Sdílení není možné", "Sdílet", "Sdílení není možné"),
        "ru" to listOf("Без доступа к геолокации навигация не сможет вас вести", "Выбрать файл", "Нажмите «Назад» ещё раз, чтобы выйти", "Не удаётся открыть приложение", "Подходящее приложение не найдено", "Не удаётся открыть", "Поделиться маршрутом", "Невозможно поделиться", "Поделиться", "Невозможно поделиться"))
    private fun tx(s: String): String {
        if (appLang.startsWith("de")) return s
        val l = txL[appLang.take(2)] ?: txL.getValue("en")
        val i = txKeys.indexOf(s)
        return if (i >= 0) l[i] else s
    }

    private fun toast(msg: String) = runOnUiThread { Toast.makeText(this, tx(msg), Toast.LENGTH_SHORT).show() }

    fun openExternal(url: String) = runOnUiThread {
        var intent: Intent? = null
        try {
            val i = if (url.startsWith("intent:")) Intent.parseUri(url, Intent.URI_INTENT_SCHEME)
                    else Intent(Intent.ACTION_VIEW, Uri.parse(url))
            intent = i
            i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            startActivity(i)
        } catch (e: ActivityNotFoundException) {
            // App nicht installiert: Ersatz-Internetseite öffnen
            val fb = intent?.getStringExtra("browser_fallback_url")
            if (fb != null) {
                try {
                    startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(fb)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
                } catch (_: Exception) {
                    toast("Keine passende App gefunden")
                }
            } else toast("Keine passende App gefunden")
        } catch (e: Exception) {
            toast("Öffnen nicht möglich")
        }
    }

    /** Wird aus der Web-App als window.AndroidBridge aufgerufen */
    inner class NaviBridge {

        /** Sprache der App melden (i18n.js), z. B. "en-GB" */
        @JavascriptInterface
        fun setLang(tag: String?) { if (!tag.isNullOrBlank()) { appLang = tag; if (ttsReady) runOnUiThread { setTtsLang(null) } } }

        @JavascriptInterface
        fun speak(text: String?, lang: String?, rate: Float): Boolean {
            val t = tts ?: return false
            if (!ttsReady || text == null) return false
            setTtsLang(lang)
            t.setSpeechRate(if (rate > 0f) rate else 1.0f)
            t.speak(text, TextToSpeech.QUEUE_FLUSH, null, "navi")
            return true
        }

        /** Ansage mit eigener Lautstärke (0.1–1.0), unabhängig vom Radio */
        @JavascriptInterface
        fun speakV(text: String?, lang: String?, rate: Float, vol: Float): Boolean {
            val t = tts ?: return false
            if (!ttsReady || text == null) return false
            setTtsLang(lang)
            t.setSpeechRate(if (rate > 0f) rate else 1.0f)
            val p = Bundle()
            p.putFloat(TextToSpeech.Engine.KEY_PARAM_VOLUME, vol.coerceIn(0.05f, 1.0f))
            t.speak(text, TextToSpeech.QUEUE_FLUSH, p, "navi")
            return true
        }

        @JavascriptInterface
        fun stop() { tts?.stop() }

        @JavascriptInterface
        fun isSpeaking(): Boolean = tts?.isSpeaking ?: false

        @JavascriptInterface
        fun openUrl(url: String) { openExternal(url) }

        @JavascriptInterface
        fun version(): String = appVersion()

        // Bildschirm beim Navigieren hell (v < 0: wieder Systemhelligkeit)
        @JavascriptInterface
        fun setBright(v: Float) { runOnUiThread { window.attributes = window.attributes.apply { screenBrightness = if (v < 0f) WindowManager.LayoutParams.BRIGHTNESS_OVERRIDE_NONE else v.coerceIn(0.05f, 1f) } } }

        // Akkustand für die Warnung unterwegs: "Prozent,lädt" (lädt = 1/0)
        @JavascriptInterface
        fun battery(): String {
            return try {
                val bi = registerReceiver(null, IntentFilter(Intent.ACTION_BATTERY_CHANGED))
                val lvl = bi?.getIntExtra(android.os.BatteryManager.EXTRA_LEVEL, -1) ?: -1
                val sc = bi?.getIntExtra(android.os.BatteryManager.EXTRA_SCALE, 100) ?: 100
                val pl = bi?.getIntExtra(android.os.BatteryManager.EXTRA_PLUGGED, 0) ?: 0
                (if (lvl >= 0 && sc > 0) (lvl * 100 / sc) else -1).toString() + "," + (if (pl != 0) "1" else "0")
            } catch (e: Exception) { "-1,0" }
        }

        @JavascriptInterface
        fun listen() { startListening() }

        @JavascriptInterface
        fun stopListen() { runOnUiThread { try { recog?.cancel() } catch (_: Exception) {} } }

        /** Ziel vom Startbildschirm-Kurzbefehl abholen (einmalig), sonst leer */
        @JavascriptInterface
        fun takeTarget(): String { val t = pendingTarget ?: ""; pendingTarget = null; return t }

        /** Text in die Zwischenablage legen (z. B. Ortsname für park4night / Search for Sites) */
        @JavascriptInterface
        fun copyText(text: String) {
            runOnUiThread {
                try {
                    val cm = getSystemService(android.content.Context.CLIPBOARD_SERVICE) as android.content.ClipboardManager
                    cm.setPrimaryClip(android.content.ClipData.newPlainText("Ort", text))
                } catch (_: Exception) {}
            }
        }

        /**
         * Ort bzw. Link direkt in einer bestimmten App öffnen (park4night, Search for Sites …),
         * damit man dort angemeldet bleibt. Reihenfolge: Links in der App anzeigen → App starten → Internetseite.
         * Antwort: "view", "launch", "web" oder "none".
         */
        @JavascriptInterface
        fun openApp(pkg: String, uris: String, fallback: String): String = openApp2(pkg, uris, fallback, false)

        /** wie openApp; mit floating=true wird versucht, die App als schwebendes Fenster zu starten */
        @JavascriptInterface
        fun openApp2(pkg: String, uris: String, fallback: String, floating: Boolean): String {
            val list = uris.split("\n").map { it.trim() }.filter { it.isNotEmpty() }
            for (u in list) {
                try {
                    val i = Intent(Intent.ACTION_VIEW, Uri.parse(u)).setPackage(pkg).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                    if (i.resolveActivity(packageManager) != null) { start(i, floating); return "view" }
                } catch (_: Exception) {}
            }
            try {
                val l = packageManager.getLaunchIntentForPackage(pkg)
                if (l != null) { l.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK); start(l, floating); return "launch" }
            } catch (_: Exception) {}
            if (fallback.isNotEmpty()) { openExternal(fallback); return "web" }
            return "none"
        }

        @JavascriptInterface
        fun saveFile(name: String, mime: String, content: String): Boolean {
            return try {
                val data = content.toByteArray(Charsets.UTF_8)
                if (Build.VERSION.SDK_INT >= 29) {
                    val v = ContentValues().apply {
                        put(MediaStore.Downloads.DISPLAY_NAME, name)
                        put(MediaStore.Downloads.MIME_TYPE, mime)
                        put(MediaStore.Downloads.IS_PENDING, 1)
                    }
                    val uri = contentResolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, v) ?: return false
                    contentResolver.openOutputStream(uri)?.use { it.write(data) } ?: return false
                    v.clear()
                    v.put(MediaStore.Downloads.IS_PENDING, 0)
                    contentResolver.update(uri, v, null, null)
                } else {
                    val dir = Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS)
                    if (!dir.exists()) dir.mkdirs()
                    FileOutputStream(File(dir, name)).use { it.write(data) }
                }
                true
            } catch (e: Exception) {
                false
            }
        }

        @JavascriptInterface
        fun shareFile(name: String, mime: String, content: String) {
            try {
                val dir = File(cacheDir, "share").apply { mkdirs() }
                val f = File(dir, name)
                FileOutputStream(f).use { it.write(content.toByteArray(Charsets.UTF_8)) }
                val uri = FileProvider.getUriForFile(this@MainActivity, "$packageName.files", f)
                val send = Intent(Intent.ACTION_SEND).apply {
                    type = mime
                    putExtra(Intent.EXTRA_STREAM, uri)
                    addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
                }
                val chooser = Intent.createChooser(send, tx("Route teilen")).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                runOnUiThread { startActivity(chooser) }
            } catch (e: Exception) {
                toast("Teilen nicht möglich")
            }
        }

        /** Text über das Android-Teilen-Menü weitergeben (z. B. Pannen-Zettel per SMS, WhatsApp, E-Mail) */
        @JavascriptInterface
        fun shareText(text: String, title: String?) {
            runOnUiThread {
                try {
                    val i = Intent(Intent.ACTION_SEND).apply { type = "text/plain"; putExtra(Intent.EXTRA_TEXT, text) }
                    startActivity(Intent.createChooser(i, title ?: tx("Teilen")).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
                } catch (e: Exception) { toast("Teilen ist nicht möglich") }
            }
        }

        /** Mobilfunk jetzt: Netzart (2G–5G), Stärke 0–4, dBm und Anbieter – für den Netz-Check, ohne zusätzliche Berechtigung */
        @JavascriptInterface
        fun netInfo(): String {
            val o = JSONObject()
            try {
                val tm = this@MainActivity.getSystemService(android.content.Context.TELEPHONY_SERVICE) as android.telephony.TelephonyManager
                o.put("op", tm.networkOperatorName ?: "")
                o.put("sim", tm.simState == android.telephony.TelephonyManager.SIM_STATE_READY)
                if (Build.VERSION.SDK_INT >= 28) {
                    val ss = tm.signalStrength
                    if (ss != null) {
                        o.put("level", ss.level)
                        if (Build.VERSION.SDK_INT >= 29) {
                            var tech = ""
                            var dbm = Int.MAX_VALUE
                            for (c in ss.cellSignalStrengths) {
                                val t = when (c) {
                                    is android.telephony.CellSignalStrengthNr -> "5G"
                                    is android.telephony.CellSignalStrengthLte -> "4G"
                                    is android.telephony.CellSignalStrengthWcdma, is android.telephony.CellSignalStrengthTdscdma -> "3G"
                                    is android.telephony.CellSignalStrengthGsm, is android.telephony.CellSignalStrengthCdma -> "2G"
                                    else -> ""
                                }
                                if (t.isNotEmpty() && (tech.isEmpty() || t == "5G")) { tech = t; dbm = c.dbm }
                            }
                            if (tech.isNotEmpty()) o.put("tech", tech)
                            if (dbm != Int.MAX_VALUE && dbm != android.telephony.CellInfo.UNAVAILABLE) o.put("dbm", dbm)
                        }
                    }
                }
            } catch (e: Exception) { }
            try {
                val cm = this@MainActivity.getSystemService(android.content.Context.CONNECTIVITY_SERVICE) as android.net.ConnectivityManager
                val caps = cm.getNetworkCapabilities(cm.activeNetwork)
                if (caps != null) {
                    o.put("wifi", caps.hasTransport(android.net.NetworkCapabilities.TRANSPORT_WIFI))
                    o.put("cell", caps.hasTransport(android.net.NetworkCapabilities.TRANSPORT_CELLULAR))
                    o.put("down", caps.linkDownstreamBandwidthKbps)
                }
            } catch (e: Exception) { }
            return o.toString()
        }
    }
}
