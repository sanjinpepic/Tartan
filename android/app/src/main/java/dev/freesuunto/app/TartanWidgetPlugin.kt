package dev.freesuunto.app

import android.content.Context
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin

/** The app hands the home-screen widget what to show (web/lib/widget.ts); the widget redraws. */
@CapacitorPlugin(name = "TartanWidget")
class TartanWidgetPlugin : Plugin() {
    override fun load() { HomeInbox.came = { notifyListeners("inbox", com.getcapacitor.JSObject()) } }
    override fun handleOnDestroy() { HomeInbox.came = null }

    /** What was told to the home screen and isn't filed yet (HomeInbox). */
    @PluginMethod
    fun inbox(call: PluginCall) = call.resolve(com.getcapacitor.JSObject().put("items", org.json.JSONArray(HomeInbox.all(context))))

    @PluginMethod
    fun filed(call: PluginCall) {
        val ids = call.getArray("ids")?.toList<String>().orEmpty()
        HomeInbox.filed(context, ids.toSet())
        GlanceProvider.changed(context)
        call.resolve()
    }

    @PluginMethod
    fun update(call: PluginCall) {
        context.getSharedPreferences(TodayWidget.PREFS, Context.MODE_PRIVATE).edit().putString("data", call.data.toString()).apply()
        TodayWidget.refresh(context)
        GlanceProvider.changed(context)
        call.resolve()
    }
}
