using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Reflection;
using HarmonyLib;
using UnityEngine;

namespace ResearchLoop
{
    internal static class Plugin
    {
        public const string Name = "ResearchLoop";

        public static void Log(string message) => Debug.Log($"[{Name}] {message}");
        public static void Warn(string message) => Debug.LogWarning($"[{Name}] {message}");
    }

    /// <summary>Starts the mod when a world has been loaded (target looked up by name, see ResearchApi).</summary>
    [HarmonyPatch]
    internal static class StartPatch
    {
        private static MethodBase TargetMethod() => AccessTools.Method("GameCamera:OnGameInitializationDone");

        private static bool Prepare()
        {
            bool found = TargetMethod() != null;
            if (!found)
            {
                Plugin.Warn("GameCamera.OnGameInitializationDone not found (game update?): the mod stays inactive");
            }
            return found;
        }

        private static void Postfix()
        {
            try
            {
                LoopBehaviour.Ensure().OnWorldLoaded();
            }
            catch (Exception e)
            {
                Plugin.Warn($"start failed: {e}");
            }
        }
    }

    /// <summary>The few UI members of the game the mod calls, looked up by name; a missing one only disables a detail.</summary>
    internal static class Game
    {
        private static readonly MethodInfo AddCursor = AccessTools.Method("GlobalStateManager:addCursorRequirement");
        private static readonly MethodInfo RemoveCursor = AccessTools.Method("GlobalStateManager:removeCursorRequirement");
        private static readonly MethodInfo InputFocused = AccessTools.Method("GlobalStateManager:IsInputFieldFocused");

        public static void Cursor(bool take)
        {
            MethodInfo m = take ? AddCursor : RemoveCursor;
            if (m != null && m.GetParameters().Length == 0)
            {
                m.Invoke(null, null);
            }
        }

        public static bool InputFieldFocused()
        {
            try
            {
                return InputFocused != null && InputFocused.GetParameters().Length == 0 && InputFocused.Invoke(null, null) is bool b && b;
            }
            catch (Exception)
            {
                return false;
            }
        }

        public static T Setting<T>(object setting, T fallback)
        {
            if (setting == null)
            {
                return fallback;
            }
            try
            {
                Type t = setting.GetType();
                object v = AccessTools.Field(t, "value")?.GetValue(setting) ?? AccessTools.Property(t, "value")?.GetValue(setting);
                return v is T typed ? typed : fallback;
            }
            catch (Exception)
            {
                return fallback;
            }
        }
    }

    /// <summary>Loops of all worlds and the chosen queue method, in &lt;user data&gt;/ResearchLoop/.</summary>
    internal static class Store
    {
        private static string Dir => Path.Combine(Application.persistentDataPath, Plugin.Name);

        public static Dictionary<string, LoopPlan> LoadLoops()
        {
            try
            {
                string file = Path.Combine(Dir, "loops.txt");
                return File.Exists(file) && new FileInfo(file).Length < 256 * 1024
                    ? LoopFile.Parse(File.ReadAllText(file))
                    : new Dictionary<string, LoopPlan>(StringComparer.Ordinal);
            }
            catch (Exception e)
            {
                Plugin.Warn("could not read loops.txt: " + e.Message);
                return new Dictionary<string, LoopPlan>(StringComparer.Ordinal);
            }
        }

        public static void SaveLoops(Dictionary<string, LoopPlan> loops)
        {
            try
            {
                Directory.CreateDirectory(Dir);
                File.WriteAllText(Path.Combine(Dir, "loops.txt"), LoopFile.Write(loops));
            }
            catch (Exception e)
            {
                Plugin.Warn("could not save loops.txt: " + e.Message);
            }
        }

        /// <summary>Queue method picked in the window, per game version (another version finds the API again).</summary>
        public static int LoadQueuer(string version)
        {
            try
            {
                string file = Path.Combine(Dir, "queue-method.txt");
                if (!File.Exists(file))
                {
                    return 0;
                }
                string[] p = File.ReadAllText(file).Trim().Split('\t');
                return p.Length == 2 && p[0] == version && int.TryParse(p[1], out int i) ? i : 0;
            }
            catch (Exception)
            {
                return 0;
            }
        }

        public static void SaveQueuer(string version, int index)
        {
            try
            {
                Directory.CreateDirectory(Dir);
                File.WriteAllText(Path.Combine(Dir, "queue-method.txt"), version + "\t" + index);
            }
            catch (Exception e)
            {
                Plugin.Warn("could not save queue-method.txt: " + e.Message);
            }
        }
    }

    /// <summary>
    /// Checks every few seconds whether research is running or queued. When nothing is, it queues the next step of
    /// the world's loop. Research the player queues by hand always goes first: the loop only fills an empty queue.
    /// </summary>
    internal sealed class LoopBehaviour : MonoBehaviour
    {
        private const float CheckSeconds = 3f;
        /// <summary>Time the game gets to start a queued research before the mod calls the attempt failed.</summary>
        private const float VerifySeconds = 8f;

        private static LoopBehaviour instance;

        private ResearchApi api;
        private Dictionary<string, LoopPlan> loops;
        private string worldKey = LoopFile.AnyWorld;
        private string worldName;
        private bool inWorld;
        private List<EndlessResearch> endless = new List<EndlessResearch>();
        private float nextCheck;
        private float nextListRefresh;

        // The last queue attempt, until the game shows research running (then the loop moves on).
        private int pendingIndex = -1;
        private string pendingId;
        private float pendingSince;

        private string status = "";
        private bool windowOpen;
        private bool cursorTaken;
        private Rect window = new Rect(0, 0, 520, 480);
        private Vector2 scroll;

        public static LoopBehaviour Ensure()
        {
            if (instance == null)
            {
                var go = new GameObject(Plugin.Name);
                DontDestroyOnLoad(go);
                instance = go.AddComponent<LoopBehaviour>();
            }
            return instance;
        }

        private LoopPlan Plan
        {
            get
            {
                if (!loops.TryGetValue(worldKey, out LoopPlan p))
                {
                    p = new LoopPlan();
                    loops[worldKey] = p;
                }
                return p;
            }
        }

        private void Awake()
        {
            loops = Store.LoadLoops();
        }

        public void OnWorldLoaded()
        {
            api = ResearchApi.Create(Store.LoadQueuer(GameVersion.Get()));
            Plugin.Log(api.Description);
            worldName = World.Current();
            worldKey = LoopFile.WorldKey(worldName);
            inWorld = true;
            endless = new List<EndlessResearch>();
            nextListRefresh = 0;
            pendingIndex = -1;
            nextCheck = Time.realtimeSinceStartup + 10f;
            status = api.CanQueue ? (Plan.Enabled ? Text.Waiting : Text.Off) : Text.CannotQueue;
        }

        private void Update()
        {
            try
            {
                if (inWorld && !windowOpen && UnityEngine.Input.GetKeyDown(Game.Setting(Config.Input.openKey, KeyCode.Keypad1)) && !Game.InputFieldFocused())
                {
                    SetWindow(true);
                }
                if (!inWorld || api == null)
                {
                    return;
                }
                if (Time.realtimeSinceStartup >= nextListRefresh)
                {
                    nextListRefresh = Time.realtimeSinceStartup + (endless.Count == 0 ? 5f : 60f);
                    endless = api.Endless();
                }
                if (Time.realtimeSinceStartup >= nextCheck)
                {
                    nextCheck = Time.realtimeSinceStartup + CheckSeconds;
                    Tick(false);
                }
            }
            catch (Exception e)
            {
                Plugin.Warn($"update failed: {e}");
                nextCheck = Time.realtimeSinceStartup + 30f;
            }
        }

        /// <summary>One check: queue the next step when the research queue is empty (or now, when forced).</summary>
        private void Tick(bool force)
        {
            LoopPlan plan = Plan;
            if (!plan.Enabled && !force && pendingIndex < 0)
            {
                status = Text.Off;
                return;
            }
            if (!api.CanQueue || !api.Ready)
            {
                status = Text.CannotQueue;
                return;
            }
            bool? busy = api.IsBusy();
            if (busy == null)
            {
                status = Text.CannotTell;
                return;
            }
            if (pendingIndex >= 0)
            {
                if (busy == true)
                {
                    // The game took it: the loop moves on.
                    Plugin.Log($"queued {pendingId}, research running");
                    plan.Queued(pendingIndex);
                    pendingIndex = -1;
                    Store.SaveLoops(loops);
                    if (!plan.Enabled)
                    {
                        status = string.Format(Text.Running, NameOf(plan.Steps.Count > 0 ? plan.Steps[plan.Next] : null));
                        return;
                    }
                }
                else if (Time.realtimeSinceStartup - pendingSince > VerifySeconds)
                {
                    // The call went through but nothing runs: stop instead of calling it again and again.
                    Plugin.Warn($"queued {pendingId} via {api.CurrentQueuer?.Describe()}, but no research started");
                    pendingIndex = -1;
                    plan.Enabled = false;
                    Store.SaveLoops(loops);
                    status = api.QueuerCount > 1 ? Text.NotStartedTryOther : Text.NotStarted;
                    return;
                }
                else
                {
                    return;
                }
            }
            if (busy == true)
            {
                status = string.Format(Text.Running, NameOf(plan.Steps.Count > 0 ? plan.Steps[plan.Next] : null));
                return;
            }
            if (plan.Steps.Count == 0)
            {
                status = Text.Empty;
                return;
            }
            int index = plan.Pick(id =>
            {
                object t = api.Find(id);
                return t != null && api.IsUnlocked(t);
            });
            if (index < 0)
            {
                status = Text.NothingUnlocked;
                return;
            }
            string stepId = plan.Steps[index];
            string error = api.Queue(api.Find(stepId));
            if (error != null)
            {
                plan.Enabled = false;
                Store.SaveLoops(loops);
                status = string.Format(Text.QueueFailed, error);
                return;
            }
            pendingIndex = index;
            pendingId = stepId;
            pendingSince = Time.realtimeSinceStartup;
            status = string.Format(Text.Queued, NameOf(stepId));
        }

        private string NameOf(string id)
        {
            if (id == null)
            {
                return "–";
            }
            EndlessResearch e = endless.FirstOrDefault(x => x.Id == id);
            if (e == null)
            {
                return id;
            }
            int? level = api?.Level(e.Template);
            return level != null ? $"{e.Name} ({Text.Level} {level})" : e.Name;
        }

        private void SetWindow(bool open)
        {
            if (open == windowOpen)
            {
                return;
            }
            windowOpen = open;
            if (open)
            {
                window.x = (Screen.width - window.width) / 2;
                window.y = (Screen.height - window.height) / 3;
                endless = api?.Endless() ?? endless;
            }
            try
            {
                if (open && !cursorTaken)
                {
                    Game.Cursor(true);
                    cursorTaken = true;
                }
                else if (!open && cursorTaken)
                {
                    Game.Cursor(false);
                    cursorTaken = false;
                }
            }
            catch (Exception e)
            {
                Plugin.Warn($"cursor: {e.Message}");
            }
        }

        // ---------- Window (Unity IMGUI) ----------

        private void OnGUI()
        {
            if (windowOpen)
            {
                window = GUI.Window(0x52534C50, window, DrawWindow, Text.Title);
            }
        }

        private void DrawWindow(int id)
        {
            LoopPlan plan = Plan;
            bool changed = false;

            GUILayout.Label(Text.Explain);
            if (worldName != null)
            {
                GUILayout.Label(string.Format(Text.World, worldName));
            }
            bool on = GUILayout.Toggle(plan.Enabled, " " + Text.Enabled);
            if (on != plan.Enabled)
            {
                plan.Enabled = on;
                pendingIndex = -1;
                nextCheck = Time.realtimeSinceStartup + 0.5f;
                changed = true;
            }
            GUILayout.Label(status);
            GUILayout.Space(6);

            GUILayout.Label(Text.LoopHeader);
            scroll = GUILayout.BeginScrollView(scroll, GUILayout.Height(190));
            if (plan.Steps.Count == 0)
            {
                GUILayout.Label(Text.Empty);
            }
            for (int i = 0; i < plan.Steps.Count; i++)
            {
                GUILayout.BeginHorizontal();
                GUILayout.Label(i == plan.Next ? ">" : "", GUILayout.Width(18));
                GUILayout.Label($"{i + 1}. {NameOf(plan.Steps[i])}", GUILayout.Width(300));
                if (GUILayout.Button(Text.NextMark, GUILayout.Width(40)))
                {
                    plan.SetNext(i);
                    changed = true;
                }
                GUI.enabled = i > 0;
                if (GUILayout.Button("^", GUILayout.Width(26)))
                {
                    plan.Move(i, -1);
                    changed = true;
                }
                GUI.enabled = i < plan.Steps.Count - 1;
                if (GUILayout.Button("v", GUILayout.Width(26)))
                {
                    plan.Move(i, 1);
                    changed = true;
                }
                GUI.enabled = true;
                if (GUILayout.Button("x", GUILayout.Width(26)))
                {
                    plan.RemoveAt(i);
                    pendingIndex = -1;
                    changed = true;
                }
                GUILayout.EndHorizontal();
            }
            GUILayout.EndScrollView();

            GUILayout.Label(Text.AddHeader);
            if (endless.Count == 0)
            {
                GUILayout.Label(api != null && api.Ready ? Text.NoEndless : Text.CannotQueue);
            }
            GUILayout.BeginHorizontal();
            int column = 0;
            foreach (EndlessResearch e in endless)
            {
                bool unlocked = api != null && api.IsUnlocked(e.Template);
                GUI.enabled = plan.Steps.Count < LoopPlan.MaxSteps;
                if (GUILayout.Button("+ " + e.Name + (unlocked ? "" : " " + Text.Locked), GUILayout.Width(245)))
                {
                    plan.Add(e.Id);
                    changed = true;
                }
                GUI.enabled = true;
                if (++column % 2 == 0)
                {
                    GUILayout.EndHorizontal();
                    GUILayout.BeginHorizontal();
                }
            }
            GUILayout.EndHorizontal();

            GUILayout.FlexibleSpace();
            if (api != null && api.QueuerCount > 1)
            {
                GUILayout.BeginHorizontal();
                GUILayout.Label(string.Format(Text.Method, api.QueuerIndex + 1, api.QueuerCount));
                if (GUILayout.Button(Text.TryOther, GUILayout.Width(170)))
                {
                    api.NextQueuer();
                    Store.SaveQueuer(GameVersion.Get(), api.QueuerIndex);
                    pendingIndex = -1;
                }
                GUILayout.EndHorizontal();
            }
            GUILayout.BeginHorizontal();
            GUI.enabled = api != null && api.CanQueue && plan.Steps.Count > 0;
            if (GUILayout.Button(Text.QueueNow))
            {
                pendingIndex = -1;
                Tick(true);
                changed = true;
            }
            GUI.enabled = true;
            if (GUILayout.Button(Text.Diagnose))
            {
                try
                {
                    status = string.Format(Text.DiagnoseWritten, Diagnose.Write(api));
                }
                catch (Exception e)
                {
                    status = e.Message;
                }
            }
            if (GUILayout.Button(Text.Close))
            {
                SetWindow(false);
            }
            GUILayout.EndHorizontal();
            if (changed)
            {
                Store.SaveLoops(loops);
            }
            GUI.DragWindow(new Rect(0, 0, 10000, 22));
        }

        private void OnDestroy()
        {
            SetWindow(false);
        }
    }

    /// <summary>Name of the loaded world (save), so every world keeps its own loop. Null when the game does not show it.</summary>
    internal static class World
    {
        private static MemberInfo member;
        private static bool searched;

        public static string Current()
        {
            if (!searched)
            {
                searched = true;
                member = Find();
                Plugin.Log("world name: " + (member != null ? $"{member.DeclaringType?.Name}.{member.Name}" : "not found"));
            }
            try
            {
                object v = member is FieldInfo f ? f.GetValue(null) : (member as PropertyInfo)?.GetValue(null);
                string s = v as string;
                return string.IsNullOrWhiteSpace(s) ? null : s.Trim();
            }
            catch (Exception)
            {
                return null;
            }
        }

        private static MemberInfo Find()
        {
            const BindingFlags flags = BindingFlags.Public | BindingFlags.NonPublic | BindingFlags.Static;
            var found = new List<MemberInfo>();
            foreach (string typeName in new[] { "GameRoot", "GlobalStateManager", "SaveManager", "WorldManager" })
            {
                Type t = AccessTools.TypeByName(typeName);
                if (t == null)
                {
                    continue;
                }
                found.AddRange(t.GetFields(flags).Where(f => f.FieldType == typeof(string)));
                found.AddRange(t.GetProperties(flags).Where(p => p.PropertyType == typeof(string) && p.GetIndexParameters().Length == 0 && p.GetGetMethod(true) != null));
            }
            string[] preferred = { "worldname", "currentworldname", "savegamename", "currentsavegamename", "savename", "worldfilename", "savegamefilename" };
            foreach (string name in preferred)
            {
                MemberInfo m = found.FirstOrDefault(x => x.Name.ToLowerInvariant().TrimStart('_') == name);
                if (m != null)
                {
                    return m;
                }
            }
            return found.FirstOrDefault(x =>
            {
                string n = x.Name.ToLowerInvariant();
                return (n.Contains("world") || n.Contains("savegame")) && n.Contains("name") && !n.Contains("default") && !n.Contains("path");
            });
        }
    }

    internal static class GameVersion
    {
        private static string cached;

        public static string Get()
        {
            if (cached != null)
            {
                return cached;
            }
            try
            {
                string file = Path.Combine(Application.dataPath, "..", "version.txt");
                cached = File.Exists(file) ? File.ReadAllText(file).Trim() : Application.version;
            }
            catch (Exception)
            {
                cached = Application.version;
            }
            return cached;
        }
    }

    /// <summary>Window texts: German when the system language is German, otherwise English.</summary>
    internal static class Text
    {
        private static readonly bool De = Application.systemLanguage == SystemLanguage.German;

        public static string Title => "Research Loop";
        public static string Explain => De
            ? "Reiht Endlos-Forschung im Kreis ein, sobald die Forschungswarteschlange leer ist. Was du selbst einreihst, kommt immer zuerst."
            : "Queues endless research in a loop whenever the research queue is empty. Research you queue yourself always goes first.";
        public static string World => De ? "Welt: {0}" : "World: {0}";
        public static string Enabled => De ? "Loop aktiv (diese Welt)" : "Loop on (this world)";
        public static string LoopHeader => De ? "Reihenfolge (> = als Nächstes):" : "Order (> = next):";
        public static string AddHeader => De ? "Hinzufügen:" : "Add:";
        public static string NextMark => De ? "> hier" : "> here";
        public static string Locked => De ? "(gesperrt)" : "(locked)";
        public static string Level => De ? "Stufe" : "level";
        public static string Empty => De ? "Noch keine Schritte. Unten eine Endlos-Forschung hinzufügen, auch mehrmals." : "No steps yet. Add endless research below, also several times.";
        public static string NoEndless => De ? "Keine Endlos-Forschung gefunden." : "No endless research found.";
        public static string Off => De ? "Loop aus." : "Loop off.";
        public static string Waiting => De ? "Wartet auf eine leere Forschungswarteschlange." : "Waiting for an empty research queue.";
        public static string Running => De ? "Forschung läuft. Als Nächstes: {0}" : "Research running. Next: {0}";
        public static string Queued => De ? "Eingereiht: {0}" : "Queued: {0}";
        public static string NothingUnlocked => De ? "Kein Schritt der Schleife ist schon freigeschaltet." : "No step of the loop is unlocked yet.";
        public static string QueueFailed => De ? "Einreihen fehlgeschlagen, Loop gestoppt: {0}" : "Queueing failed, loop stopped: {0}";
        public static string NotStarted => De
            ? "Eingereiht, aber das Spiel hat nichts gestartet. Loop gestoppt (Diagnose schreiben)."
            : "Queued, but the game started nothing. Loop stopped (write a diagnose).";
        public static string NotStartedTryOther => De
            ? "Eingereiht, aber das Spiel hat nichts gestartet. Loop gestoppt: \"Andere Methode\" probieren."
            : "Queued, but the game started nothing. Loop stopped: try \"Other method\".";
        public static string CannotQueue => De
            ? "Forschung kann nicht eingereiht werden (Spiel-Update?). Diagnose schreiben."
            : "Cannot queue research (game update?). Write a diagnose.";
        public static string CannotTell => De ? "Kann nicht erkennen, ob Forschung läuft. Diagnose schreiben." : "Cannot tell whether research is running. Write a diagnose.";
        public static string Method => De ? "Einreih-Methode {0} von {1}" : "Queue method {0} of {1}";
        public static string TryOther => De ? "Andere Methode" : "Other method";
        public static string QueueNow => De ? "Jetzt einreihen" : "Queue now";
        public static string Diagnose => De ? "Diagnose" : "Diagnose";
        public static string DiagnoseWritten => De ? "Diagnose geschrieben: {0}" : "Diagnose written: {0}";
        public static string Close => De ? "Schließen" : "Close";
    }
}
