package expo.modules.t3nativecontrols

import android.content.Context
import android.content.Intent
import android.net.Uri
import androidx.core.content.pm.ShortcutInfoCompat
import androidx.core.content.pm.ShortcutManagerCompat
import androidx.core.graphics.drawable.IconCompat

/** One thread offered by name in the share sheet. The app itself decides where a share goes. */
object ShareTarget {
  private const val ID = "share-target"
  private const val LAST = 100

  // The <share-target> that withAndroidShareTarget.cjs declares names the same category.
  private const val CATEGORY = "com.t3tools.t3code.SHARE_TARGET"

  fun set(context: Context, label: String, uri: String) {
    val shortcut = ShortcutInfoCompat.Builder(context, ID)
      .setShortLabel(label)
      .setIcon(IconCompat.createWithResource(context, context.applicationInfo.icon))
      .setCategories(setOf(CATEGORY))
      .setIntent(Intent(Intent.ACTION_VIEW, Uri.parse(uri)).setPackage(context.packageName))
      .setLongLived(true)
      // Hiding it from the launcher would hide it from the share sheet too, so it goes last there.
      .setRank(LAST)
      .build()
    ShortcutManagerCompat.addDynamicShortcuts(context, listOf(shortcut))
  }

  fun clear(context: Context) {
    ShortcutManagerCompat.removeLongLivedShortcuts(context, listOf(ID))
  }
}
