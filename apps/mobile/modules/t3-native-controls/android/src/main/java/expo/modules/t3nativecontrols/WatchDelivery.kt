package expo.modules.t3nativecontrols

import android.content.Context
import android.net.Uri
import android.util.Log
import androidx.core.content.edit
import com.google.android.gms.tasks.Task
import com.google.android.gms.tasks.Tasks
import com.google.android.gms.wearable.DataClient
import com.google.android.gms.wearable.DataEventBuffer
import com.google.android.gms.wearable.DataMapItem
import com.google.android.gms.wearable.MessageEvent
import com.google.android.gms.wearable.PutDataMapRequest
import com.google.android.gms.wearable.Wearable
import com.google.android.gms.wearable.WearableListenerService
import java.io.File
import java.util.concurrent.TimeUnit

private const val TAG = "T3AppUpdate"
private const val PREFERENCES = "t3-watch-update"
private const val OFFERED = "offered"
private const val APPROVED = "approved"
private const val CALL_TIMEOUT_SECONDS = 10L
private const val CONFIRM_SECONDS = 60

/**
 * Hands the watch app's builds to the paired watch, which has no connection of its own to the
 * server. The watch's half is WatchUpdate.kt in apps/wear.
 */
internal object WatchDelivery {
  const val PATH_INSTALL = "/t3code-update/install"
  private const val PATH_PHONE = "/t3code-update/phone"
  private val WATCH_URI = Uri.parse("wear://*/t3code-update/watch")

  /** The versions a watch reports: the running one, and one waiting for a tap. */
  private class Watch(val nodeId: String, val installed: Long, val staged: Long)

  private fun <T> await(task: Task<T>): T = Tasks.await(task, CALL_TIMEOUT_SECONDS, TimeUnit.SECONDS)

  private fun preferences(context: Context) = context.getSharedPreferences(PREFERENCES, Context.MODE_PRIVATE)

  /** Empty until a watch app that can update itself has opened once. */
  private fun watches(context: Context): List<Watch> {
    val items = await(Wearable.getDataClient(context).getDataItems(WATCH_URI, DataClient.FILTER_LITERAL))
    return try {
      items.mapNotNull { item ->
        val map = DataMapItem.fromDataItem(item).dataMap
        item.uri.host?.let { Watch(it, map.getLong("installed"), map.getLong("staged")) }
      }
    } finally {
      items.release()
    }
  }

  /** Downloads `version` if a watch lacks it, and sends it to each such watch in reach. */
  fun deliver(context: Context, version: Long, download: (File) -> Boolean) {
    preferences(context).edit { putLong(OFFERED, version) }
    val behind = watches(context).filter { maxOf(it.installed, it.staged) < version }
    val file = File(context.filesDir, "watch-update/$version.apk")
    file.parentFile?.listFiles()?.filter { behind.isEmpty() || !it.name.startsWith("$version.") }?.forEach(File::delete)
    if (behind.isEmpty()) return
    if (!file.exists()) {
      file.parentFile?.mkdirs()
      val partial = File(file.path + ".part")
      if (!download(partial)) return
      check(partial.renameTo(file)) { "Could not keep the watch update." }
    }
    val reachable = await(Wearable.getNodeClient(context).connectedNodes).map { it.id }.toSet()
    behind.filter { it.nodeId in reachable }.forEach { send(context, it.nodeId, version, file) }
  }

  private fun send(context: Context, nodeId: String, version: Long, file: File) {
    val client = Wearable.getChannelClient(context)
    val channel = await(client.openChannel(nodeId, "/t3code-update/apk/$version/${file.length()}"))
    // The watch closes the channel once it has read everything; closing it here could cut that off.
    await(client.getOutputStream(channel)).use { output -> file.inputStream().use { it.copyTo(output) } }
    // Until the watch confirms, another check would send the same build again.
    repeat(CONFIRM_SECONDS) {
      if (watches(context).any { it.nodeId == nodeId && maxOf(it.installed, it.staged) >= version }) return
      Thread.sleep(1000)
    }
    error("The watch did not confirm version $version.")
  }

  /** Lets the watch show its Update button, and install every version a tap has approved. */
  fun publish(context: Context, ready: Boolean) {
    val request = PutDataMapRequest.create(PATH_PHONE).apply {
      dataMap.putBoolean("ready", ready)
      dataMap.putLong("approved", preferences(context).getLong(APPROVED, 0))
    }
    await(Wearable.getDataClient(context).putDataItem(request.asPutDataRequest().setUrgent()))
  }

  /** A watch out of reach, or still receiving its build, installs it when it can. */
  fun approve(context: Context) = preferences(context).edit(commit = true) {
    putLong(APPROVED, preferences(context).getLong(OFFERED, 0))
  }
}

class WatchUpdateListenerService : WearableListenerService() {
  @Suppress("TooGenericExceptionCaught") // The user is looking at the watch, so tell them there.
  override fun onMessageReceived(event: MessageEvent) {
    if (event.path != WatchDelivery.PATH_INSTALL) return
    try {
      AppUpdate.install(applicationContext)
    } catch (error: Exception) {
      Log.w(TAG, "Could not install the update the watch asked for", error)
      ApkInstall.notifyResult(applicationContext, "Couldn't update T3 Code", error.message, null)
    }
  }

  // The watch reports in when it installs, receives or first opens a build.
  override fun onDataChanged(events: DataEventBuffer) = AppUpdate.checkSoon(applicationContext)
}
