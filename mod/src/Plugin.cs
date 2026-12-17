using System;
using System.Collections;
using System.IO;
using System.Reflection;
using System.Text;
using HarmonyLib;
using UnityEngine;
using UnityEngine.Networking;

namespace ResearchSync
{
    internal static class Plugin
    {
        public const string Name = "ResearchSync";

        /// <summary>
        /// The only address the mod talks to. Fixed on purpose: the mod cannot be pointed somewhere else by a setting,
        /// a file or a server answer.
        /// </summary>
        public const string Endpoint = "https://foundry.felixstaude.de/api/mod/research";

        public static void Log(string message) => Debug.Log($"[{Name}] {message}");
        public static void Warn(string message) => Debug.LogWarning($"[{Name}] {message}");
    }

    /// <summary>
    /// Starts the mod's behaviour when a world has been loaded. The target is looked up by name, like every other game
    /// member the mod uses (see Game), so the DLL does not depend on the exact build of the game's Main.dll.
    /// </summary>
    [HarmonyPatch]
    internal static class StartPatch
    {
        private static MethodBase TargetMethod() => AccessTools.Method("GameCamera:OnGameInitializationDone");

        /// <summary>Skips the patch (with a log line) instead of failing the mod load when a game update renamed it.</summary>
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
                SyncBehaviour.Ensure().OnWorldLoaded();
            }
            catch (Exception e)
            {
                Plugin.Warn($"start failed: {e}");
            }
        }
    }

    /// <summary>
    /// The few game members the mod calls, looked up by name once. A missing one is logged and skipped, so a game
    /// update can at worst disable a detail (cursor, input check), never crash the game.
    /// </summary>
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
            else
            {
                Plugin.Warn("GlobalStateManager cursor methods not found");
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

        /// <summary>Value of a mod setting (a field or a property named value, depending on the game build).</summary>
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

    /// <summary>
    /// The mod code and the world it was entered in, kept in a small file in the game's user data folder
    /// (never in a world or mod setting). Line 1: code, line 2: world name (may be empty).
    /// </summary>
    internal static class CodeFile
    {
        private static string PathOf() => Path.Combine(Application.persistentDataPath, Plugin.Name, "modcode.txt");

        public static string Load(out string world)
        {
            world = null;
            try
            {
                string file = PathOf();
                if (!File.Exists(file) || new FileInfo(file).Length > 1024)
                {
                    return null;
                }
                string[] lines = File.ReadAllText(file).Split('\n');
                world = lines.Length > 1 && lines[1].Trim().Length > 0 ? lines[1].Trim() : null;
                return ModCode.Normalize(lines[0].Trim());
            }
            catch (Exception)
            {
                return null;
            }
        }

        public static void Save(string code, string world)
        {
            try
            {
                string file = PathOf();
                if (code == null)
                {
                    if (File.Exists(file))
                    {
                        File.Delete(file);
                    }
                    return;
                }
                Directory.CreateDirectory(Path.GetDirectoryName(file));
                string w = (world ?? "").Replace("\r", " ").Replace("\n", " ");
                File.WriteAllText(file, code + "\n" + (w.Length > 200 ? w.Substring(0, 200) : w));
            }
            catch (Exception e)
            {
                Plugin.Warn($"could not save the mod code: {e.Message}");
            }
        }
    }

    /// <summary>
    /// Hotkey, window and sending. Lives for the whole game session (DontDestroyOnLoad) and works while a world is loaded.
    /// </summary>
    internal sealed class SyncBehaviour : MonoBehaviour
    {
        private const float PollSeconds = 20f;
        private const float BackoffSeconds = 60f;

        private static SyncBehaviour instance;

        private ResearchReader reader;
        private string code;
        /// <summary>World the code was entered in (null: unknown, then the code applies to every world).</summary>
        private string codeWorld;
        /// <summary>The loaded world is another one than the code was entered in: nothing is sent until Connect.</summary>
        private bool otherWorld;
        private string input = "";
        private bool windowOpen;
        private bool cursorTaken;
        private Rect window = new Rect(0, 0, 440, 250);
        private float nextPoll;
        private float notBefore;
        private bool sending;
        private string lastSent;
        private ResearchState lastState;
        private string status = "";
        private DateTime? lastOk;

        public static SyncBehaviour Ensure()
        {
            if (instance == null)
            {
                var go = new GameObject("ResearchSync");
                DontDestroyOnLoad(go);
                instance = go.AddComponent<SyncBehaviour>();
            }
            return instance;
        }

        private void Awake()
        {
            code = CodeFile.Load(out codeWorld);
            input = code ?? "";
            status = code == null ? Text.NoCode : "";
        }

        /// <summary>New world: find the research API again and send its state soon.</summary>
        public void OnWorldLoaded()
        {
            reader = ResearchReader.Create();
            Plugin.Log(reader.Description);
            lastSent = null;
            lastState = null;
            nextPoll = Time.realtimeSinceStartup + 5f;
            string world = World.Current();
            otherWorld = code != null && codeWorld != null && world != null && world != codeWorld;
            if (!reader.CanRead)
            {
                status = Text.CannotRead;
            }
            else if (otherWorld)
            {
                status = string.Format(Text.OtherWorld, codeWorld);
            }
        }

        private void Update()
        {
            try
            {
                if (UnityEngine.Input.GetKeyDown(Game.Setting(Config.Input.openKey, KeyCode.Keypad0)) && !windowOpen && !Game.InputFieldFocused())
                {
                    SetWindow(true);
                }
                if (Time.realtimeSinceStartup >= nextPoll)
                {
                    nextPoll = Time.realtimeSinceStartup + PollSeconds;
                    if (Game.Setting(Config.Sync.enabled, true))
                    {
                        Poll(false);
                    }
                }
            }
            catch (Exception e)
            {
                Plugin.Warn($"update failed: {e.Message}");
                nextPoll = Time.realtimeSinceStartup + BackoffSeconds;
            }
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
                input = code ?? "";
                window.x = (Screen.width - window.width) / 2;
                window.y = (Screen.height - window.height) / 3;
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

        /// <summary>Reads the research state and sends it when it changed (or always when forced).</summary>
        private void Poll(bool force)
        {
            if (code == null || sending || reader == null || !reader.CanRead || otherWorld)
            {
                return;
            }
            if (!force && Time.realtimeSinceStartup < notBefore)
            {
                return;
            }
            ResearchState state = reader.Read(GameVersion.Get());
            if (state == null)
            {
                return;
            }
            lastState = state;
            string fingerprint = state.Fingerprint();
            if (!force && fingerprint == lastSent)
            {
                return;
            }
            StartCoroutine(Send(state, code, fingerprint));
        }

        private IEnumerator Send(ResearchState state, string sendCode, string fingerprint)
        {
            sending = true;
            status = Text.Sending;
            byte[] body = Encoding.UTF8.GetBytes(state.ToJson(sendCode));
            using (var request = new UnityWebRequest(Plugin.Endpoint, UnityWebRequest.kHttpVerbPOST))
            {
                request.uploadHandler = new UploadHandlerRaw(body);
                request.downloadHandler = new DownloadHandlerBuffer();
                request.SetRequestHeader("Content-Type", "application/json");
                request.timeout = 15;
                request.redirectLimit = 0;
                yield return request.SendWebRequest();

                bool networkError = request.result == UnityWebRequest.Result.ConnectionError;
                SendResult result = SendResults.FromStatus(request.responseCode, networkError);
                sending = false;
                if (sendCode != code)
                {
                    // The code changed while sending: that answer is about the old one.
                    yield break;
                }
                switch (result)
                {
                    case SendResult.Ok:
                        lastSent = fingerprint;
                        lastOk = DateTime.Now;
                        status = string.Format(Text.Sent, state.Research.Count + state.Unlocks.Count, lastOk.Value.ToString("HH:mm"));
                        break;
                    case SendResult.UnknownCode:
                        status = Text.UnknownCode;
                        notBefore = Time.realtimeSinceStartup + BackoffSeconds * 5;
                        break;
                    case SendResult.TooOften:
                        status = Text.TooOften;
                        notBefore = Time.realtimeSinceStartup + BackoffSeconds;
                        break;
                    case SendResult.Rejected:
                        status = Text.Rejected;
                        notBefore = Time.realtimeSinceStartup + BackoffSeconds * 5;
                        Plugin.Warn($"website refused the report (HTTP {request.responseCode})");
                        break;
                    default:
                        status = Text.NetworkError;
                        notBefore = Time.realtimeSinceStartup + BackoffSeconds;
                        break;
                }
            }
        }

        private void Connect(string typed)
        {
            string normalized = ModCode.Normalize(typed);
            if (normalized == null)
            {
                status = Text.InvalidCode;
                return;
            }
            code = normalized;
            codeWorld = World.Current();
            otherWorld = false;
            CodeFile.Save(code, codeWorld);
            lastSent = null;
            notBefore = 0;
            status = Text.Saved;
            Poll(true);
        }

        private void Disconnect()
        {
            code = null;
            input = "";
            codeWorld = null;
            otherWorld = false;
            CodeFile.Save(null, null);
            lastSent = null;
            status = Text.NoCode;
        }

        // ---------- Window (Unity IMGUI, no assets needed) ----------

        private void OnGUI()
        {
            if (!windowOpen)
            {
                return;
            }
            window = GUI.Window(0x52534E43, window, DrawWindow, Text.Title);
        }

        private void DrawWindow(int id)
        {
            GUILayout.Label(Text.Explain);
            GUILayout.Space(6);
            GUILayout.BeginHorizontal();
            GUILayout.Label(Text.CodeLabel, GUILayout.Width(80));
            GUI.SetNextControlName("ResearchSyncCode");
            input = ModCode.FilterTyping(GUILayout.TextField(input, 14, GUILayout.Width(140)));
            if (GUILayout.Button(Text.Paste, GUILayout.Width(110)))
            {
                input = ModCode.FilterTyping(GUIUtility.systemCopyBuffer ?? "");
            }
            GUILayout.EndHorizontal();
            if (code != null)
            {
                GUILayout.Label(string.Format(Text.Connected, ModCode.Format(code)) + (codeWorld != null ? $" ({codeWorld})" : ""));
            }
            GUILayout.Space(4);
            GUILayout.Label(status);
            if (reader != null && !reader.CanRead)
            {
                GUILayout.Label(Text.CannotRead);
            }
            GUILayout.FlexibleSpace();
            GUILayout.BeginHorizontal();
            if (GUILayout.Button(Text.Connect))
            {
                Connect(input);
            }
            GUI.enabled = code != null && !sending && !otherWorld;
            if (GUILayout.Button(Text.SendNow))
            {
                notBefore = 0;
                Poll(true);
            }
            GUI.enabled = code != null;
            if (GUILayout.Button(Text.Disconnect))
            {
                Disconnect();
            }
            GUI.enabled = true;
            if (GUILayout.Button(Text.Close))
            {
                SetWindow(false);
            }
            GUILayout.EndHorizontal();
            GUI.DragWindow(new Rect(0, 0, 10000, 22));
        }

        private void OnDestroy()
        {
            SetWindow(false);
        }
    }

    /// <summary>Window texts: German when the system language is German, otherwise English.</summary>
    internal static class Text
    {
        private static readonly bool De = Application.systemLanguage == SystemLanguage.German;

        public static string Title => De ? "Forschungs-Sync (Foundry Calculator)" : "Research Sync (Foundry Calculator)";
        public static string Explain => De
            ? "Sendet deinen Forschungsstand an deine Gruppe auf foundry.felixstaude.de. Den Mod-Code erzeugst du dort im Gruppen-Menü."
            : "Sends your research state to your group on foundry.felixstaude.de. Create the mod code there in the group menu.";
        public static string CodeLabel => De ? "Mod-Code" : "Mod code";
        public static string Paste => De ? "Einfügen" : "Paste";
        public static string Connect => De ? "Verbinden" : "Connect";
        public static string SendNow => De ? "Jetzt senden" : "Send now";
        public static string Disconnect => De ? "Trennen" : "Disconnect";
        public static string Close => De ? "Schließen" : "Close";
        public static string Connected => De ? "Verbunden mit Mod-Code {0}" : "Connected with mod code {0}";
        public static string NoCode => De ? "Noch kein Mod-Code eingetragen." : "No mod code entered yet.";
        public static string InvalidCode => De ? "Der Mod-Code hat 10 Ziffern." : "The mod code has 10 digits.";
        public static string Saved => De ? "Gespeichert, sende …" : "Saved, sending …";
        public static string Sending => De ? "Sende …" : "Sending …";
        public static string Sent => De ? "{0} Forschungen gesendet um {1}." : "{0} research sent at {1}.";
        public static string UnknownCode => De ? "Mod-Code unbekannt: im Gruppen-Menü einen neuen erzeugen." : "Unknown mod code: create a new one in the group menu.";
        public static string TooOften => De ? "Zu viele Anfragen, versuche es gleich wieder." : "Too many requests, trying again shortly.";
        public static string Rejected => De ? "Die Website hat die Daten abgelehnt (siehe Player.log)." : "The website refused the data (see Player.log).";
        public static string NetworkError => De ? "Website nicht erreichbar, versuche es später wieder." : "Website not reachable, trying again later.";
        public static string OtherWorld => De
            ? "Der Mod-Code gehört zur Welt \"{0}\". Für diese Welt nichts gesendet: Verbinden klicken, um hierher zu wechseln."
            : "The mod code belongs to world \"{0}\". Nothing sent for this world: click Connect to switch to it.";
        public static string CannotRead => De
            ? "Forschungsstand kann nicht gelesen werden (Spiel-Update?). Details in Player.log."
            : "Cannot read the research state (game update?). Details in Player.log.";
    }
}
