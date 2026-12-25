package com.bookly.voip

import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.telecom.PhoneAccount
import android.telecom.PhoneAccountHandle
import android.telecom.TelecomManager
import androidx.core.app.NotificationCompat
import com.google.firebase.messaging.FirebaseMessagingService
import com.google.firebase.messaging.RemoteMessage

/**
 * Reçoit les messages FCM HTTP v1 haute priorité (data-only) pour Bookly Call.
 *
 * IMPORTANT :
 * Une notification push ne garantit PAS à elle seule qu'un appel audio sera connecté.
 * Elle réveille l'application (si Android et les restrictions batterie l'autorisent) afin
 * d'ouvrir l'interface native d'appel entrant / Telecom ConnectionService et d'établir la
 * session WebRTC via Internet. Aucun appel GSM n'est utilisé.
 */
class BooklyFirebaseMessagingService : FirebaseMessagingService() {

    override fun onMessageReceived(remoteMessage: RemoteMessage) {
        val data = remoteMessage.data
        if (data["type"] != "bookly_incoming_call") return

        val callId = data["callId"] ?: return
        val callerName = data["callerName"] ?: "Appelant Bookly"
        val salonName = data["salonName"] ?: ""
        val callerUid = data["callerUid"] ?: ""

        // 1. Tenter l'affichage via TelecomManager (self-managed ConnectionService)
        val routedViaTelecom = tryTriggerTelecomIncomingCall(
            callId = callId,
            callerName = callerName,
            callerUid = callerUid,
            salonName = salonName
        )

        // 2. Notification plein écran de repli (compatible écran verrouillé sous réserve de USE_FULL_SCREEN_INTENT)
        if (!routedViaTelecom) {
            showFullScreenCallNotification(callId, callerName, salonName)
        }
    }

    private fun tryTriggerTelecomIncomingCall(
        callId: String,
        callerName: String,
        callerUid: String,
        salonName: String
    ): Boolean {
        return try {
            val telecomManager = getSystemService(Context.TELECOM_SERVICE) as TelecomManager
            val componentName = ComponentName(this, BooklyConnectionService::class.java)
            val handle = PhoneAccountHandle(componentName, PHONE_ACCOUNT_ID)

            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                val account = PhoneAccount.builder(handle, "Bookly Call (Internet)")
                    .setCapabilities(PhoneAccount.CAPABILITY_SELF_MANAGED)
                    .build()
                telecomManager.registerPhoneAccount(account)

                val extras = Bundle().apply {
                    putString("callId", callId)
                    putString("callerName", callerName)
                    putString("callerUid", callerUid)
                    putString("salonName", salonName)
                    putParcelable(
                        TelecomManager.EXTRA_INCOMING_CALL_ADDRESS,
                        Uri.fromParts("sip", callId, null)
                    )
                }
                telecomManager.addNewIncomingCall(handle, extras)
                true
            } else {
                false
            }
        } catch (_: SecurityException) {
            false
        } catch (_: Exception) {
            false
        }
    }

    private fun showFullScreenCallNotification(
        callId: String,
        callerName: String,
        salonName: String
    ) {
        val manager = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val channel = NotificationChannel(
                CHANNEL_ID,
                "Appels entrants Bookly Call",
                NotificationManager.IMPORTANCE_HIGH
            ).apply {
                description = "Alertes d'appels audio WebRTC 100 % Internet"
                lockscreenVisibility = NotificationCompat.VISIBILITY_PUBLIC
                enableVibration(true)
            }
            manager.createNotificationChannel(channel)
        }

        val fullScreenIntent = Intent(this, BooklyIncomingCallActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP
            putExtra("callId", callId)
            putExtra("callerName", callerName)
            putExtra("salonName", salonName)
        }

        val pendingFlags = PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        val fullScreenPendingIntent = PendingIntent.getActivity(this, callId.hashCode(), fullScreenIntent, pendingFlags)

        val subtitle = if (salonName.isNotBlank()) "$salonName · Audio WebRTC" else "Appel audio Internet (0 GSM)"

        val notification = NotificationCompat.Builder(this, CHANNEL_ID)
            .setSmallIcon(android.R.drawable.stat_sys_phone_call)
            .setContentTitle("Appel entrant — $callerName")
            .setContentText(subtitle)
            .setPriority(NotificationCompat.PRIORITY_MAX)
            .setCategory(NotificationCompat.CATEGORY_CALL)
            .setAutoCancel(true)
            .setOngoing(true)
            .setFullScreenIntent(fullScreenPendingIntent, true)
            .setContentIntent(fullScreenPendingIntent)
            .build()

        manager.notify(callId.hashCode(), notification)
    }

    override fun onNewToken(token: String) {
        // À transmettre au WebView Capacitor/Bookly pour appeler registerMyDevicePushToken()
        super.onNewToken(token)
    }

    companion object {
        const val CHANNEL_ID = "bookly_call_incoming_channel"
        const val PHONE_ACCOUNT_ID = "bookly_call_voip_account"
    }
}
