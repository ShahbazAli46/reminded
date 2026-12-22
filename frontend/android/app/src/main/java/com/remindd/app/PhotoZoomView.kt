package com.remindd.app

import android.content.Context
import android.view.MotionEvent
import android.widget.FrameLayout
import com.facebook.react.ReactPackage
import com.facebook.react.bridge.NativeModule
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.uimanager.ThemedReactContext
import com.facebook.react.uimanager.ViewGroupManager
import com.facebook.react.uimanager.ViewManager
import com.facebook.react.uimanager.annotations.ReactProp
import kotlin.math.hypot
import kotlin.math.max

// React Native still loads the image. Android owns the entire pointer stream
// and transforms the child without changing the detector's coordinate space.
class PhotoZoomView(context: Context) : FrameLayout(context) {
    var aspect = 0f
    private var lastX = 0f
    private var lastY = 0f

    private var lastSpan = 0f

    // Measure both pointers directly. ScaleGestureDetector can end the gesture
    // before a tight pinch reaches the original fit on high-density displays.
    private fun trackPinch(event: MotionEvent) {
        val child = getChildAt(0) ?: return
        val x = (event.getX(0) + event.getX(1) - width) / 2f
        val y = (event.getY(0) + event.getY(1) - height) / 2f
        val span = hypot(event.getX(1) - event.getX(0), event.getY(1) - event.getY(0))
        if (lastSpan > 0f && event.actionMasked == MotionEvent.ACTION_MOVE) {
            val scale = (child.scaleX * span / lastSpan).coerceIn(1f, 5f)
            val ratio = scale / child.scaleX
            transform(scale, x + (child.translationX - lastX) * ratio,
                y + (child.translationY - lastY) * ratio)
        }
        lastSpan = span
        lastX = x
        lastY = y
    }

    private fun transform(scale: Float, x: Float, y: Float) {
        val child = getChildAt(0) ?: return
        val imageWidth = if (aspect > 0) minOf(width.toFloat(), height * aspect) else width.toFloat()
        val imageHeight = if (aspect > 0) minOf(height.toFloat(), width / aspect) else height.toFloat()
        val dx = max(0f, (imageWidth * scale - width) / 2f)
        val dy = max(0f, (imageHeight * scale - height) / 2f)
        child.scaleX = scale
        child.scaleY = scale
        child.translationX = x.coerceIn(-dx, dx)
        child.translationY = y.coerceIn(-dy, dy)
    }

    override fun onSizeChanged(w: Int, h: Int, oldw: Int, oldh: Int) {
        super.onSizeChanged(w, h, oldw, oldh)
        transform(1f, 0f, 0f)
    }

    override fun onInterceptTouchEvent(event: MotionEvent) = true

    override fun onTouchEvent(event: MotionEvent): Boolean {
        when (event.actionMasked) {
            MotionEvent.ACTION_DOWN -> {
                lastSpan = 0f
                parent?.requestDisallowInterceptTouchEvent(true)
                lastX = event.x
                lastY = event.y
            }
            MotionEvent.ACTION_POINTER_DOWN -> {
                lastSpan = 0f
                if (event.pointerCount == 2) trackPinch(event)
            }
            MotionEvent.ACTION_POINTER_UP -> {
                lastSpan = 0f
                if (event.pointerCount != 2) return true
                // Continue dragging with the remaining finger without jumping.
                val remaining = 1 - event.actionIndex
                lastX = event.getX(remaining)
                lastY = event.getY(remaining)
            }
            MotionEvent.ACTION_MOVE -> if (event.pointerCount == 2) {
                trackPinch(event)
            } else if (event.pointerCount == 1) {
                val child = getChildAt(0) ?: return true
                transform(child.scaleX, child.translationX + event.x - lastX, child.translationY + event.y - lastY)
                lastX = event.x
                lastY = event.y
            }
            MotionEvent.ACTION_UP, MotionEvent.ACTION_CANCEL -> parent?.requestDisallowInterceptTouchEvent(false)
        }
        return true
    }
}

class PhotoZoomManager : ViewGroupManager<PhotoZoomView>() {
    override fun getName() = "ReminddPhotoZoom"
    override fun createViewInstance(context: ThemedReactContext) = PhotoZoomView(context)

    @ReactProp(name = "imageAspect")
    fun setImageAspect(view: PhotoZoomView, aspect: Float) { view.aspect = aspect }
}

class PhotoZoomPackage : ReactPackage {
    override fun createNativeModules(context: ReactApplicationContext) = emptyList<NativeModule>()
    override fun createViewManagers(context: ReactApplicationContext): List<ViewManager<*, *>> = listOf(PhotoZoomManager())
}
