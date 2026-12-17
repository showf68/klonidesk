package me.icall.klonidesk

import org.json.JSONArray
import org.json.JSONObject

/**
 * Conversation gardee sur le telephone (23/11) : les derniers elements d'une session, ecrits a la fermeture de l'ecran et relus a
 * l'ouverture suivante pour l'afficher AUSSITOT (le flux du serveur la remplace des qu'il arrive). Les demandes d'accord encore
 * ouvertes ne sont pas gardees (elles reviennent du serveur si elles sont toujours la) ; les sorties d'outils sont raccourcies.
 */
object ItemsDisk {
    private const val MAX = 250

    fun write(list: List<Item>): String {
        val a = JSONArray()
        for (it in list.takeLast(MAX)) {
            val o = JSONObject().put("key", it.key)
            when (it) {
                is Item.User -> o.put("t", "u").put("text", it.text.take(20000)).put("nimg", it.nimg).put("ts", it.ts).put("imgs", JSONArray(it.imgs))
                is Item.Ai -> o.put("t", "a").put("text", it.text.take(40000))
                is Item.Tool -> o.put("t", "t").put("id", it.id).put("name", it.name).put("sum", it.sum.take(600)).put("out", it.out.take(400)).put("err", it.err).put("subs", JSONArray(it.subs.takeLast(10))).put("imgs", JSONArray(it.imgs)).put("files", JSONArray(it.files))
                is Item.Note -> o.put("t", "n").put("text", it.text.take(2000)).put("lvl", it.lvl)
                is Item.Perm -> if (it.done != null) o.put("t", "p").put("text", it.done) else continue
                is Item.Peer -> o.put("t", "m").put("pkey", it.pkey).put("from", it.from).put("text", it.text.take(6000)).put("lu", it.lu).put("ts", it.ts)
                is Item.Sep -> o.put("t", "s")
                is Item.More -> o.put("t", "x")
                is Item.Quota -> o.put("t", "q").put("at", it.at).put("engine", it.engine).put("account", it.account).put("model", it.model).put("msg", it.msg.take(400)).put("recovered", it.recovered).put("state", it.state)
            }
            a.put(o)
        }
        return JSONObject().put("v", 1).put("items", a).toString()
    }

    fun read(s: String): List<Item> {
        val j = JSONObject(s)
        if (j.optInt("v") != 1) return emptyList()
        val a = j.optJSONArray("items") ?: return emptyList()
        val out = ArrayList<Item>(a.length())
        for (i in 0 until a.length()) {
            val o = a.optJSONObject(i) ?: continue
            val k = "d" + i // cle propre a la copie (jamais melangee avec les elements du flux)
            when (o.optString("t")) {
                "u" -> out.add(Item.User(k, o.optString("text"), o.optInt("nimg"), o.optLong("ts"), strs(o, "imgs")))
                "a" -> out.add(Item.Ai(k, o.optString("text")))
                "t" -> { val sb = o.optJSONArray("subs"); out.add(Item.Tool(k, o.optString("id"), o.optString("name"), o.optString("sum"), o.optString("out"), o.optBoolean("err"), true, if (sb == null) emptyList() else List(sb.length()) { sb.optString(it) }, strs(o, "imgs"), strs(o, "files"))) }
                "n" -> out.add(Item.Note(k, o.optString("text"), o.optString("lvl")))
                "p" -> out.add(Item.Note(k, "✓ " + o.optString("text"), ""))
                "m" -> out.add(Item.Peer(k, o.optString("pkey"), o.optString("from"), o.optString("text"), o.optBoolean("lu"), o.optLong("ts")))
                "s" -> out.add(Item.Sep(k))
                "x" -> out.add(Item.More(k))
                "q" -> out.add(Item.Quota(k, o.optLong("at"), o.optString("engine"), o.optString("account"), o.optString("model"), o.optString("msg"), o.optBoolean("recovered"), o.optString("state")))
            }
        }
        return out
    }
}
