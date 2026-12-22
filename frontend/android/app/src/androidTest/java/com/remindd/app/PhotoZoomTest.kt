package com.remindd.app

import android.os.SystemClock
import android.view.InputDevice
import android.view.MotionEvent
import android.widget.ImageView
import androidx.test.platform.app.InstrumentationRegistry
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class PhotoZoomTest {
    @Test fun pinchDragAndFit() {
        val instrumentation = InstrumentationRegistry.getInstrumentation()
        instrumentation.runOnMainSync {
            val context = instrumentation.targetContext
            val host = PhotoZoomView(context)
            val image = ImageView(context)
            host.addView(image)
            host.aspect = 1f
            host.layout(0, 0, 1080, 1920)
            image.layout(0, 0, 1080, 1920)

            val start = SystemClock.uptimeMillis()
            var time = start
            fun touch(action: Int, vararg xs: Int) {
                val ids = Array(xs.size) { index ->
                    MotionEvent.PointerProperties().apply { id = index; toolType = MotionEvent.TOOL_TYPE_FINGER }
                }
                val points = Array(xs.size) { index ->
                    MotionEvent.PointerCoords().apply { x = xs[index].toFloat(); y = 960f; pressure = 1f; size = 1f }
                }
                val event = MotionEvent.obtain(start, time, action, xs.size, ids, points,
                    0, 0, 1f, 1f, 0, 0, InputDevice.SOURCE_TOUCHSCREEN, 0)
                try { assertTrue(host.dispatchTouchEvent(event)) } finally { event.recycle() }
                time += 16
            }
            val second = 1 shl MotionEvent.ACTION_POINTER_INDEX_SHIFT
            touch(MotionEvent.ACTION_DOWN, 440)
            touch(MotionEvent.ACTION_POINTER_DOWN or second, 440, 640)
            for (span in 120..480 step 20) touch(MotionEvent.ACTION_MOVE, 540 - span, 540 + span)
            assertTrue("Pinch scale was ${image.scaleX}", image.scaleX > 1.5f)
            assertEquals(image.scaleX, image.scaleY, 0.001f)
            touch(MotionEvent.ACTION_POINTER_UP or second, 60, 1020)
            touch(MotionEvent.ACTION_MOVE, 150)
            assertEquals(90f, image.translationX, 0.1f)
            touch(MotionEvent.ACTION_POINTER_DOWN or second, 150, 930)
            for (span in 370 downTo 10 step 20) touch(MotionEvent.ACTION_MOVE, 540 - span, 540 + span)
            touch(MotionEvent.ACTION_POINTER_UP or second, 530, 550)
            touch(MotionEvent.ACTION_UP, 530)
            assertEquals(1f, image.scaleX, 0.001f)
            assertEquals(0f, image.translationX, 0.001f)
        }
    }
}
