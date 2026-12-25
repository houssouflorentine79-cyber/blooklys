package com.bookly.voip

import android.app.KeyguardManager
import android.content.Context
import android.content.Intent
import android.os.Build
import android.os.Bundle
import android.view.WindowManager
import android.widget.Button
import android.widget.TextView
import androidx.appcompat.app.AppCompatActivity

/**
 * Écran natif d'appel entrant affiché au-dessus de l'écran de verrouillage Android.
 * Transmet l'action choisie (accept / reject) à l'activité principale Capacitor/Bookly.
 */
class BooklyIncomingCallActivity : AppCompatActivity() {

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O_MR1) {
            setShowWhenLocked(true)
            setTurnScreenOn(true)
            val keyguardManager = getSystemService(Context.KEYGUARD_SERVICE) as KeyguardManager
            keyguardManager.requestDismissKeyguard(this, null)
        } else {
            @Suppress("DEPRECATION")
            window.addFlags(
                WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED or
                    WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON or
                    WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON
            )
        }

        setContentView(R.layout.activity_incoming_call)

        val callId = intent.getStringExtra("callId") ?: ""
        val callerName = intent.getStringExtra("callerName") ?: "Appelant Bookly"
        val salonName = intent.getStringExtra("salonName") ?: "Audio chiffré WebRTC · 0 GSM"

        findViewById<TextView>(R.id.tvCallerName).text = callerName
        findViewById<TextView>(R.id.tvSalonSubtitle).text = salonName

        findViewById<Button>(R.id.btnAcceptCall).setOnClickListener {
            openMainAppWithAction("accept", callId)
            finish()
        }

        findViewById<Button>(R.id.btnRejectCall).setOnClickListener {
            openMainAppWithAction("reject", callId)
            finish()
        }
    }

    private fun openMainAppWithAction(action: String, callId: String) {
        val launchIntent = packageManager.getLaunchIntentForPackage(packageName)?.apply {
            flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP
            putExtra("booklyCallAction", action)
            putExtra("callId", callId)
        }
        if (launchIntent != null) startActivity(launchIntent)
    }
}
