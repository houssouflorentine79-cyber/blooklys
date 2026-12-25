package com.bookly.voip

import android.content.Intent
import android.os.Build
import android.telecom.Connection
import android.telecom.ConnectionRequest
import android.telecom.ConnectionService
import android.telecom.DisconnectCause
import android.telecom.PhoneAccountHandle
import android.telecom.TelecomManager
import androidx.annotation.RequiresApi

/**
 * Telecom ConnectionService self-managed pour BOOKLY CALL (VoIP 100 % Internet).
 * Aucun appel GSM / PSTN n'est effectué.
 */
@RequiresApi(Build.VERSION_CODES.O)
class BooklyConnectionService : ConnectionService() {

    override fun onCreateIncomingConnection(
        connectionManagerPhoneAccount: PhoneAccountHandle?,
        request: ConnectionRequest?
    ): Connection {
        val extras = request?.extras
        val callId = extras?.getString("callId") ?: ""
        val callerName = extras?.getString("callerName") ?: "Appelant Bookly"
        val salonName = extras?.getString("salonName") ?: ""

        val connection = BooklyVoipConnection(this, callId, callerName, salonName)
        connection.setConnectionProperties(Connection.PROPERTY_SELF_MANAGED)
        connection.setCallerDisplayName(callerName, TelecomManager.PRESENTATION_ALLOWED)
        connection.setAudioModeIsVoip(true)
        connection.setRinging()
        return connection
    }

    override fun onCreateIncomingConnectionFailed(
        connectionManagerPhoneAccount: PhoneAccountHandle?,
        request: ConnectionRequest?
    ) {
        super.onCreateIncomingConnectionFailed(connectionManagerPhoneAccount, request)
    }

    private class BooklyVoipConnection(
        private val service: ConnectionService,
        private val callId: String,
        private val callerName: String,
        private val salonName: String
    ) : Connection() {

        override fun onShowIncomingCallUi() {
            val intent = Intent(service, BooklyIncomingCallActivity::class.java).apply {
                flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP
                putExtra("callId", callId)
                putExtra("callerName", callerName)
                putExtra("salonName", salonName)
            }
            service.startActivity(intent)
        }

        override fun onAnswer() {
            setActive()
            // Ouvrir l'activité WebView Bookly avec le paramètre ?incomingCallId=<callId>
            val launchIntent = service.packageManager.getLaunchIntentForPackage(service.packageName)?.apply {
                flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP
                putExtra("booklyCallAction", "accept")
                putExtra("callId", callId)
            }
            if (launchIntent != null) service.startActivity(launchIntent)
        }

        override fun onReject() {
            setDisconnected(DisconnectCause(DisconnectCause.REJECTED))
            destroy()
            val launchIntent = service.packageManager.getLaunchIntentForPackage(service.packageName)?.apply {
                flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP
                putExtra("booklyCallAction", "reject")
                putExtra("callId", callId)
            }
            if (launchIntent != null) service.startActivity(launchIntent)
        }

        override fun onDisconnect() {
            setDisconnected(DisconnectCause(DisconnectCause.LOCAL))
            destroy()
        }
    }
}
