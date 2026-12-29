package com.t3tools.t3code.wear

import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.pm.PackageInstaller
import android.net.Uri
import android.os.Build
import android.util.Log
import android.widget.Toast
import androidx.core.content.IntentCompat
import androidx.core.content.edit
import androidx.core.content.pm.PackageInfoCompat
import com.google.android.gms.tasks.Tasks
import com.google.android.gms.wearable.ChannelClient
import com.google.android.gms.wearable.DataClient
import com.google.android.gms.wearable.DataEventBuffer
import com.google.android.gms.wearable.DataMapItem
import com.google.android.gms.wearable.PutDataMapRequest
import com.google.android.gms.wearable.Wearable
import com.google.android.gms.wearable.WearableListenerService
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.tasks.await
import kotlinx.coroutines.withContext
import java.io.File
import java.io.IOException
import kotlin.concurrent.thread

private const val TAG = "T3WatchUpdate"
private const val UPDATE_PREFS = "t3wear-update"
private const val KEY_REOPEN = "reopen"

/** The watch may install a build once the phone's approved version covers it. */
internal fun shouldInstall(installed: Long, staged: Long?, approved: Long): Boolean =
    staged != null && staged > installed && approved >= staged

/** Where a watch build of `version` and `size` bytes arrives, or null for any other channel. */
internal fun parseApkPath(path: String): Pair<Long, Long>? {
    val parts = path.removePrefix(WatchUpdate.PATH_APK).takeIf { it != path }?.split('/') ?: return null
    if (parts.size != 2) return null
    return (parts[0].toLongOrNull() ?: return null) to (parts[1].toLongOrNull() ?: return null)
}

/**
 * Keeps the watch build the phone hands over, and installs it once either device is tapped. The
 * phone's half is WatchDelivery.kt in the t3-native-controls module.
 */
internal object WatchUpdate {
    const val PATH_APK = "/t3code-update/apk/"
    private const val PATH_WATCH = "/t3code-update/watch"
    private const val PATH_INSTALL = "/t3code-update/install"
    private val PHONE_URI = Uri.parse("wear://*/t3code-update/phone")

    @Volatile var appVisible = false

    class PhoneState(val ready: Boolean, val approved: Long)

    /** What a tap would update; null when both apps are current. */
    enum class Available { Both, Phone, Watch }

    private fun directory(context: Context) = File(context.filesDir, "update").apply { mkdirs() }
    private fun stagedFile(context: Context) = File(directory(context), "staged.apk")

    private fun installedVersion(context: Context) =
        PackageInfoCompat.getLongVersionCode(context.packageManager.getPackageInfo(context.packageName, 0))

    private fun versionOf(context: Context, apk: File): Long? =
        context.packageManager.getPackageArchiveInfo(apk.path, 0)
            ?.takeIf { it.packageName == context.packageName }
            ?.let(PackageInfoCompat::getLongVersionCode)

    /** The build waiting to be installed. One the app has caught up with is deleted. */
    private fun stagedVersion(context: Context): Long? {
        val file = stagedFile(context)
        if (!file.exists()) return null
        return versionOf(context, file)?.takeIf { it > installedVersion(context) }
            ?: null.also { file.delete() }
    }

    private fun phoneState(context: Context): PhoneState {
        val items = Tasks.await(Wearable.getDataClient(context).getDataItems(PHONE_URI, DataClient.FILTER_LITERAL))
        return try {
            val maps = items.map { DataMapItem.fromDataItem(it).dataMap }
            PhoneState(maps.any { it.getBoolean("ready") }, maps.maxOfOrNull { it.getLong("approved") } ?: 0)
        } finally {
            items.release()
        }
    }

    suspend fun available(context: Context): Available? = withContext(Dispatchers.IO) {
        val phone = phoneState(context).ready
        val watch = stagedVersion(context) != null
        when {
            phone && watch -> Available.Both
            phone -> Available.Phone
            watch -> Available.Watch
            else -> null
        }
    }

    /** Tells the phone what is here, so it sends only a build the watch lacks. */
    fun report(context: Context) {
        val request = PutDataMapRequest.create(PATH_WATCH).apply {
            dataMap.putLong("installed", installedVersion(context))
            dataMap.putLong("staged", stagedVersion(context) ?: 0)
        }
        Tasks.await(Wearable.getDataClient(context).putDataItem(request.asPutDataRequest().setUrgent()))
    }

    /** One tap on the watch: the phone approves the watch build and installs its own. */
    suspend fun installBoth(context: Context) {
        val phoneError = try {
            val nodes = Wearable.getNodeClient(context).connectedNodes.await()
            if (nodes.isEmpty()) throw IOException("Your phone is not connected.")
            for (node in nodes) {
                Wearable.getMessageClient(context).sendMessage(node.id, PATH_INSTALL, ByteArray(0)).await()
            }
            null
        } catch (error: Exception) {
            error
        }
        val staged = withContext(Dispatchers.IO) {
            (stagedVersion(context) != null).also { if (it) install(context) }
        }
        if (phoneError != null && !staged) throw phoneError
    }

    fun installIfApproved(context: Context) {
        if (shouldInstall(installedVersion(context), stagedVersion(context), phoneState(context).approved)) {
            install(context)
        }
    }

    fun receive(context: Context, channel: ChannelClient.Channel) {
        val (version, size) = parseApkPath(channel.path) ?: return
        val client = Wearable.getChannelClient(context)
        val partial = File(directory(context), "incoming.part")
        try {
            Tasks.await(client.getInputStream(channel)).use { input ->
                partial.outputStream().use { input.copyTo(it) }
            }
            if (partial.length() != size) throw IOException("Received ${partial.length()} of $size bytes.")
            if (versionOf(context, partial) != version) throw IOException("Not the offered build.")
            if (!partial.renameTo(stagedFile(context))) throw IOException("Could not keep the update.")
        } finally {
            partial.delete()
            client.close(channel)
        }
        report(context)
        installIfApproved(context)
    }

    @Synchronized
    private fun install(context: Context) {
        val file = stagedFile(context)
        if (!file.exists()) return
        val installer = context.packageManager.packageInstaller
        val params = PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL)
        // Android then refuses any other package, and checks the signature against this app.
        params.setAppPackageName(context.packageName)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            params.setRequireUserAction(PackageInstaller.SessionParams.USER_ACTION_NOT_REQUIRED)
        }
        // The other launcher taps and the phone's approval can overlap; only one session goes on.
        installer.mySessions.forEach { installer.abandonSession(it.sessionId) }
        val sessionId = installer.createSession(params)
        try {
            installer.openSession(sessionId).use { session ->
                session.openWrite("base.apk", 0, file.length()).use { output ->
                    file.inputStream().use { it.copyTo(output) }
                    session.fsync(output)
                }
                // Written synchronously because the install ends this process.
                context.getSharedPreferences(UPDATE_PREFS, Context.MODE_PRIVATE)
                    .edit(commit = true) { putBoolean(KEY_REOPEN, appVisible) }
                val callback = PendingIntent.getBroadcast(
                    context,
                    sessionId,
                    Intent(context, WatchUpdateReceiver::class.java),
                    PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_MUTABLE,
                )
                session.commit(callback.intentSender)
            }
        } catch (error: Exception) {
            installer.abandonSession(sessionId)
            throw error
        }
    }

    /** Android allows opening from here only with "display over other apps"; otherwise it stays closed. */
    fun onReplaced(context: Context) {
        val prefs = context.getSharedPreferences(UPDATE_PREFS, Context.MODE_PRIVATE)
        if (prefs.getBoolean(KEY_REOPEN, false)) {
            prefs.edit(commit = true) { remove(KEY_REOPEN) }
            context.packageManager.getLaunchIntentForPackage(context.packageName)
                ?.let { context.startActivity(it) }
        }
        report(context)
    }
}

/** Wakes for the phone's builds and approvals while the app is closed. */
class WatchUpdateService : WearableListenerService() {
    override fun onChannelOpened(channel: ChannelClient.Channel) = attempt("receive") {
        WatchUpdate.receive(applicationContext, channel)
    }

    override fun onDataChanged(events: DataEventBuffer) = attempt("install") {
        WatchUpdate.installIfApproved(applicationContext)
    }

    private fun attempt(step: String, action: () -> Unit) {
        try {
            action()
        } catch (error: Exception) {
            // The phone offers the build again on its next check.
            Log.w(TAG, "Could not $step the watch update", error)
        }
    }
}

/** Receives install results, and the broadcast that follows the app replacing itself. */
class WatchUpdateReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        if (intent.action == Intent.ACTION_MY_PACKAGE_REPLACED) {
            val pending = goAsync()
            thread {
                try {
                    WatchUpdate.onReplaced(context.applicationContext)
                } catch (error: Exception) {
                    Log.w(TAG, "Could not report the installed version", error)
                } finally {
                    pending.finish()
                }
            }
            return
        }
        val status = intent.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE)
        if (status == PackageInstaller.STATUS_PENDING_USER_ACTION) {
            IntentCompat.getParcelableExtra(intent, Intent.EXTRA_INTENT, Intent::class.java)
                ?.let { context.startActivity(it.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) }
        } else if (status != PackageInstaller.STATUS_SUCCESS) {
            val reason = intent.getStringExtra(PackageInstaller.EXTRA_STATUS_MESSAGE)
            Log.w(TAG, "Install failed with status $status: $reason")
            Toast.makeText(context, "Couldn't update: ${reason ?: "try again"}", Toast.LENGTH_LONG).show()
        }
    }
}
