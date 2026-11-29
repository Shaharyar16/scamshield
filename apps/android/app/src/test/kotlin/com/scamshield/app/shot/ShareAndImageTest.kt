package com.scamshield.app.shot

import android.app.Application
import android.content.ClipData
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.net.Uri
import androidx.test.ext.junit.runners.AndroidJUnit4
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import java.io.ByteArrayInputStream
import java.io.ByteArrayOutputStream
import java.io.File

@RunWith(AndroidJUnit4::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [36], application = Application::class)
class ShareAndImageTest {

    private fun send(type: String?) = Intent(Intent.ACTION_SEND).apply { if (type != null) setType(type) }

    @Test fun sharedText() {
        assertEquals(ShareInput.Text("Your parcel is held"), ShareInput.from(send("text/plain").putExtra(Intent.EXTRA_TEXT, "  Your parcel is held ")))
        assertEquals(ShareInput.Unsupported, ShareInput.from(send("text/plain").putExtra(Intent.EXTRA_TEXT, "  ")))
    }

    @Test fun sharedImageByStreamOrClipData() {
        val uri = Uri.parse("content://media/external/images/media/42")
        assertEquals(ShareInput.Image(uri), ShareInput.from(send("image/png").putExtra(Intent.EXTRA_STREAM, uri)))
        assertEquals(ShareInput.Image(uri), ShareInput.from(send("image/jpeg").apply { clipData = ClipData.newRawUri("", uri) }))
        assertEquals("no picture in it", ShareInput.Unsupported, ShareInput.from(send("image/png")))
        assertEquals("never a file:// path (could point at our own files)", ShareInput.Unsupported,
            ShareInput.from(send("image/png").putExtra(Intent.EXTRA_STREAM, Uri.parse("file:///data/data/com.scamshield.app/shared_prefs/x.xml"))))
    }

    @Test fun unknownTypesAndOtherActions() {
        assertEquals(ShareInput.Unsupported, ShareInput.from(send("application/pdf").putExtra(Intent.EXTRA_STREAM, Uri.parse("content://x/1"))))
        assertEquals(ShareInput.Unsupported, ShareInput.from(send("video/mp4").putExtra(Intent.EXTRA_STREAM, Uri.parse("content://x/1"))))
        assertNull(ShareInput.from(Intent(Intent.ACTION_VIEW)))
        assertNull(ShareInput.from(Intent(Intent.ACTION_MAIN)))
        assertNull(ShareInput.from(null))
    }

    @Test fun sizesKeepTheAspectRatio() {
        assertEquals(1, ImageLoading.sampleSize(800, 600))
        assertEquals(2, ImageLoading.sampleSize(1080, 2400))
        assertEquals(4, ImageLoading.sampleSize(3000, 4500))
        assertEquals(720 to 1480, ImageLoading.targetSize(720, 1480, 2000))
        assertEquals(498 to 1024, ImageLoading.targetSize(720, 1480))
        assertEquals(1024 to 576, ImageLoading.targetSize(1920, 1080))
    }

    private fun png(w: Int, h: Int): ByteArray {
        val b = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888)
        Canvas(b).drawColor(Color.rgb(238, 241, 236))
        return ByteArrayOutputStream().also { b.compress(Bitmap.CompressFormat.PNG, 100, it) }.toByteArray()
    }

    @Test fun bigPicturesAreDownscaledToAtMost1024() {
        val bytes = png(1440, 3200)
        val bmp = ImageLoading.decode({ ByteArrayInputStream(bytes) })!!
        assertEquals(1024, maxOf(bmp.width, bmp.height))
        assertEquals(1440.0 / 3200, bmp.width.toDouble() / bmp.height, 0.01)
        assertEquals(Bitmap.Config.ARGB_8888, bmp.config)
        val small = ImageLoading.decode({ ByteArrayInputStream(png(300, 500)) })!!
        assertEquals(300 to 500, small.width to small.height)
    }

    @Test fun theInventedExampleReceiptDecodes() {
        val f = File(System.getProperty("scamshield.fixtures")!!).parentFile.resolve("../../../../apps/web/public/examples/fake-payment-example.png").canonicalFile
        val bmp = ImageLoading.decode({ f.inputStream() })!!
        assertEquals(498 to 1024, bmp.width to bmp.height)
    }

    @Test fun notAPictureIsNull() {
        assertNull(ImageLoading.decode({ ByteArrayInputStream("not a picture".toByteArray()) }))
        assertNull(ImageLoading.decode({ null }))
        val app: Application = androidx.test.core.app.ApplicationProvider.getApplicationContext()
        assertNull("no such content", ImageLoading.decode(app.contentResolver, Uri.parse("content://nothing/here")))
    }
}
