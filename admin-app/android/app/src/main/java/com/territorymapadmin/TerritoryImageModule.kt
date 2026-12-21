package com.territorymapadmin

import android.content.Intent
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.Path
import android.graphics.Typeface
import androidx.core.content.FileProvider
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import java.io.File
import java.io.FileOutputStream
import java.net.HttpURLConnection
import java.net.URL
import org.json.JSONArray
import org.json.JSONObject

/**
 * Draws the territory picture from the plan computed in TypeScript
 * (`domain/territoryImage.ts`) and opens the system share sheet. This side
 * only draws: every position, label and file name arrives ready in the plan.
 */
class TerritoryImageModule(private val reactContext: ReactApplicationContext) :
    ReactContextBaseJavaModule(reactContext) {

    private class TileError(message: String, cause: Throwable? = null) : Exception(message, cause)

    private class DecodedTile(val bitmap: Bitmap, val dx: Float, val dy: Float)

    override fun getName(): String = "TerritoryImage"

    @ReactMethod
    fun shareImage(planJson: String, promise: Promise) {
        Thread {
            val tiles = mutableListOf<DecodedTile>()
            var image: Bitmap? = null
            try {
                val plan = JSONObject(planJson)
                // Any missing tile aborts everything: a map with holes is not shared.
                downloadTiles(plan, tiles)
                image = draw(plan, tiles)
                val file = writePng(image, plan.getString("fileName"))
                openShareSheet(file)
                promise.resolve(null)
            } catch (e: TileError) {
                promise.reject("TILE_ERROR", e.message, e)
            } catch (e: Exception) {
                promise.reject("IMAGE_ERROR", e.message, e)
            } finally {
                tiles.forEach { it.bitmap.recycle() }
                image?.recycle()
            }
        }.start()
    }

    private fun downloadTiles(plan: JSONObject, into: MutableList<DecodedTile>) {
        val userAgent = plan.getString("userAgent")
        val tiles = plan.getJSONArray("tiles")
        for (i in 0 until tiles.length()) {
            val tile = tiles.getJSONObject(i)
            into.add(
                DecodedTile(
                    downloadTile(tile.getString("url"), userAgent),
                    tile.getDouble("dx").toFloat(),
                    tile.getDouble("dy").toFloat(),
                ),
            )
        }
    }

    private fun downloadTile(tileUrl: String, userAgent: String): Bitmap {
        var connection: HttpURLConnection? = null
        try {
            connection = URL(tileUrl).openConnection() as HttpURLConnection
            connection.requestMethod = "GET"
            connection.setRequestProperty("User-Agent", userAgent)
            connection.connectTimeout = 15000
            connection.readTimeout = 15000
            connection.connect()
            if (connection.responseCode !in 200..299) {
                throw TileError("Tile server answered HTTP ${connection.responseCode}")
            }
            return connection.inputStream.use { BitmapFactory.decodeStream(it) }
                ?: throw TileError("Tile could not be decoded")
        } catch (e: TileError) {
            throw e
        } catch (e: Exception) {
            throw TileError(e.message ?: "Tile download failed", e)
        } finally {
            connection?.disconnect()
        }
    }

    private fun draw(plan: JSONObject, tiles: List<DecodedTile>): Bitmap {
        val width = plan.getInt("width")
        val height = plan.getInt("height")
        val headerHeight = plan.getInt("headerHeight").toFloat()
        val mapHeight = plan.getInt("mapHeight").toFloat()

        val bitmap = Bitmap.createBitmap(width, height, Bitmap.Config.ARGB_8888)
        val canvas = Canvas(bitmap)
        canvas.drawColor(Color.WHITE)

        drawHeader(canvas, plan.getJSONObject("header"))

        // Everything in the plan is in map-area pixels: clip and shift by the header.
        canvas.save()
        canvas.translate(0f, headerHeight)
        canvas.clipRect(0f, 0f, width.toFloat(), mapHeight)
        val tilePaint = Paint(Paint.FILTER_BITMAP_FLAG)
        tiles.forEach { canvas.drawBitmap(it.bitmap, it.dx, it.dy, tilePaint) }

        drawPolygon(
            canvas,
            plan.getJSONArray("boundary"),
            Color.argb(15, 21, 95, 192), // rgba(21,95,192,0.06)
            Color.parseColor("#124F9F"),
            5f,
        )
        val blocks = plan.getJSONArray("blocks")
        for (i in 0 until blocks.length()) {
            drawPolygon(
                canvas,
                blocks.getJSONObject(i).getJSONArray("outline"),
                Color.argb(36, 21, 95, 192), // rgba(21,95,192,0.14)
                Color.parseColor("#155FC0"),
                2.5f,
            )
        }
        for (i in 0 until blocks.length()) {
            val block = blocks.getJSONObject(i)
            val at = block.getJSONObject("labelAt")
            drawLabel(canvas, block.getString("label"), at.getDouble("x").toFloat(), at.getDouble("y").toFloat())
        }
        drawAttribution(canvas, plan.getString("attribution"), width.toFloat(), mapHeight)
        canvas.restore()
        return bitmap
    }

    private fun drawHeader(canvas: Canvas, header: JSONObject) {
        val title = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            color = Color.parseColor("#10233F")
            textSize = 40f
            typeface = Typeface.DEFAULT_BOLD
        }
        val subtitle = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            color = Color.parseColor("#5A6B83")
            textSize = 26f
        }
        // Canvas draws text on the baseline; shift by the font metrics so the
        // given y is the vertical middle of the line, as in the desktop image.
        canvas.drawText(header.getString("title"), 32f, 34f - middleOffset(title), title)
        val line = "${header.getString("leader")}   ·   ${header.getString("since")}"
        canvas.drawText(line, 32f, 72f - middleOffset(subtitle), subtitle)
    }

    private fun drawPolygon(canvas: Canvas, points: JSONArray, fill: Int, stroke: Int, strokeWidth: Float) {
        if (points.length() == 0) return
        val path = Path()
        for (i in 0 until points.length()) {
            val point = points.getJSONObject(i)
            val x = point.getDouble("x").toFloat()
            val y = point.getDouble("y").toFloat()
            if (i == 0) path.moveTo(x, y) else path.lineTo(x, y)
        }
        path.close()
        canvas.drawPath(path, Paint(Paint.ANTI_ALIAS_FLAG).apply {
            style = Paint.Style.FILL
            color = fill
        })
        canvas.drawPath(path, Paint(Paint.ANTI_ALIAS_FLAG).apply {
            style = Paint.Style.STROKE
            color = stroke
            this.strokeWidth = strokeWidth
            strokeJoin = Paint.Join.ROUND
        })
    }

    private fun drawLabel(canvas: Canvas, label: String, x: Float, y: Float) {
        val base = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            textSize = 30f
            typeface = Typeface.DEFAULT_BOLD
            textAlign = Paint.Align.CENTER
        }
        val baseline = y - middleOffset(base)
        // White halo first, then the ink on top, so the number reads over any tile.
        val halo = Paint(base).apply {
            style = Paint.Style.STROKE
            strokeWidth = 7f
            strokeJoin = Paint.Join.ROUND
            color = Color.WHITE
        }
        canvas.drawText(label, x, baseline, halo)
        val ink = Paint(base).apply {
            style = Paint.Style.FILL
            color = Color.parseColor("#10233F")
        }
        canvas.drawText(label, x, baseline, ink)
    }

    private fun drawAttribution(canvas: Canvas, text: String, width: Float, mapHeight: Float) {
        val paint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            color = Color.parseColor("#10233F")
            textSize = 18f
        }
        val pad = 6f
        val textWidth = paint.measureText(text)
        val right = width
        val bottom = mapHeight
        val left = right - textWidth - 2 * pad
        val top = bottom - 18f - 2 * pad
        val background = Paint().apply {
            color = Color.argb(217, 255, 255, 255) // white at 85%
            style = Paint.Style.FILL
        }
        canvas.drawRect(left, top, right, bottom, background)
        canvas.drawText(text, left + pad, bottom - pad - paint.descent(), paint)
    }

    /** Distance from the text's baseline up to its vertical middle. */
    private fun middleOffset(paint: Paint): Float {
        val metrics = paint.fontMetrics
        return (metrics.ascent + metrics.descent) / 2f
    }

    private fun writePng(bitmap: Bitmap, fileName: String): File {
        val directory = File(reactContext.cacheDir, "shared").apply { mkdirs() }
        // The plan's name is plain `territorio-<n>.png`; never trust it as a path.
        val file = File(directory, File(fileName).name)
        FileOutputStream(file).use { output ->
            if (!bitmap.compress(Bitmap.CompressFormat.PNG, 100, output)) {
                throw IllegalStateException("PNG could not be written")
            }
        }
        return file
    }

    private fun openShareSheet(file: File) {
        val uri = FileProvider.getUriForFile(
            reactContext,
            "${reactContext.packageName}.fileprovider",
            file,
        )
        val send = Intent(Intent.ACTION_SEND).apply {
            type = "image/png"
            putExtra(Intent.EXTRA_STREAM, uri)
            addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        }
        val chooser = Intent.createChooser(send, "Compartilhar imagem")
        val activity = reactContext.currentActivity
        if (activity != null) {
            activity.startActivity(chooser)
        } else {
            chooser.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            reactContext.startActivity(chooser)
        }
    }
}
