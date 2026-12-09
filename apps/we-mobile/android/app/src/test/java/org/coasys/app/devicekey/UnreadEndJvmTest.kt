package org.coasys.app.devicekey

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * A link's thread ends as soon as it has sent its last step or its error, which then waits for the
 * next `linkNext`. That call sweeps ended links before it reads, so the sweep must leave this one.
 */
class UnreadEndJvmTest {
  private var now = 0L
  private val end = UnreadEnd(keepNanos = 100, now = { now })

  @Test
  fun anEndNobodyHasReadYetIsKept() {
    assertFalse(end.due(ended = true))
    now = 99
    assertFalse(end.due(ended = true))
  }

  @Test
  fun anEndNobodyReadsIsClosedAfterAWhileCountedFromWhenItWasFirstSeen() {
    now = 1_000
    assertFalse(end.due(ended = false))
    now = 5_000
    assertFalse(end.due(ended = true))
    now = 5_100
    assertTrue(end.due(ended = true))
  }

  @Test
  fun aLinkStillRunningIsNeverDue() {
    for (at in listOf(0L, 100L, 1_000_000L)) {
      now = at
      assertFalse(end.due(ended = false))
    }
  }
}
