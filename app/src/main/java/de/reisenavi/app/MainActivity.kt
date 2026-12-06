package de.reisenavi.app

import android.Manifest
import android.annotation.SuppressLint
import android.app.ActivityOptions
import android.content.ActivityNotFoundException
import android.content.ContentValues
import android.content.Intent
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
                    fileLauncher.launch(Intent.createChooser(i, "Datei wählen"))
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
        web.loadUrl("https://appassets.androidplatform.net/assets/www/index.html?v=" + ver)
    }

    override fun onInit(status: Int) {
        if (status == TextToSpeech.SUCCESS) {
            tts?.setLanguage(Locale.GERMANY)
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

    private fun toast(msg: String) = runOnUiThread { Toast.makeText(this, msg, Toast.LENGTH_SHORT).show() }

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

        @JavascriptInterface
        fun speak(text: String?, lang: String?, rate: Float): Boolean {
            val t = tts ?: return false
            if (!ttsReady || text == null) return false
            t.setLanguage(if (lang != null && lang.startsWith("en")) Locale.UK else Locale.GERMANY)
            t.setSpeechRate(if (rate > 0f) rate else 1.0f)
            t.speak(text, TextToSpeech.QUEUE_FLUSH, null, "navi")
            return true
        }

        /** Ansage mit eigener Lautstärke (0.1–1.0), unabhängig vom Radio */
        @JavascriptInterface
        fun speakV(text: String?, lang: String?, rate: Float, vol: Float): Boolean {
            val t = tts ?: return false
            if (!ttsReady || text == null) return false
            t.setLanguage(if (lang != null && lang.startsWith("en")) Locale.UK else Locale.GERMANY)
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
                val chooser = Intent.createChooser(send, "Route teilen").addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                runOnUiThread { startActivity(chooser) }
            } catch (e: Exception) {
                toast("Teilen nicht möglich")
            }
        }
    }
}
