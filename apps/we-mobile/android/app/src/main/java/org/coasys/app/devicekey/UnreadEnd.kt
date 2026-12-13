package org.coasys.app.devicekey

import java.util.concurrent.TimeUnit

/**
 * When a link whose native side ended may be closed although no call has read its end. The end (the
 * last step, or why the link failed) waits inside the link for the next `linkNext`, so closing it at
 * once loses it. It is kept for a while, then closed for a page that never asks.
 */
class UnreadEnd(
  private val keepNanos: Long = TimeUnit.MINUTES.toNanos(5),
  private val now: () -> Long = System::nanoTime,
) {
  private var seenAt: Long? = null

  /** Whether the link may be closed, [ended] being what its native side says now. */
  @Synchronized
  fun due(ended: Boolean): Boolean {
    if (!ended) return false
    val first = seenAt ?: now().also { seenAt = it }
    return now() - first >= keepNanos
  }
}
