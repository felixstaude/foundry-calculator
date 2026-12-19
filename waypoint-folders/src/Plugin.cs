using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Reflection;
using HarmonyLib;
using UnityEngine;

namespace WaypointFolders
{
    internal static class Plugin
    {
        public const string Name = "WaypointFolders";

        public static void Log(string message) => Debug.Log($"[{Name}] {message}");
        public static void Warn(string message) => Debug.LogWarning($"[{Name}] {message}");

        /// <summary>True while the folder name field has the keyboard (the game then treats keys as typing).</summary>
        public static bool TextFocused;
        /// <summary>True while the mouse is over the folder panel (clicks there do not reach the map below).</summary>
        public static bool MouseOver;
    }

    /// <summary>Starts the mod when a world has been loaded.</summary>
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
                FolderBehaviour.Ensure().OnWorldLoaded();
            }
            catch (Exception e)
            {
                Plugin.Warn($"start failed: {e}");
            }
        }
    }

    /// <summary>While a folder name is typed, the game's "is an input field focused" answers yes, so keys do not
    /// trigger game actions (hotbar, map keys).</summary>
    [HarmonyPatch]
    internal static class InputFocusPatch
    {
        private static MethodBase TargetMethod() => AccessTools.Method("GlobalStateManager:IsInputFieldFocused");

        private static bool Prepare()
        {
            var m = TargetMethod() as MethodInfo;
            bool ok = m != null && m.ReturnType == typeof(bool);
            Plugin.Log("typing guard: " + (ok ? "GlobalStateManager.IsInputFieldFocused" : "not found (keys typed into folder names may reach the game)"));
            return ok;
        }

        private static void Postfix(ref bool __result)
        {
            if (Plugin.TextFocused)
            {
                __result = true;
            }
        }
    }

    /// <summary>While the mouse is over the folder panel, the game's UI input module skips its frame, so a click on
    /// the panel does not also click the map or its waypoint list below.</summary>
    [HarmonyPatch]
    internal static class PointerBlockPatch
    {
        private static MethodBase TargetMethod()
        {
            Type custom = AccessTools.TypeByName("CustomStandaloneInputModule");
            return (custom != null ? AccessTools.DeclaredMethod(custom, "Process") : null)
                ?? AccessTools.Method("UnityEngine.EventSystems.StandaloneInputModule:Process");
        }

        private static bool Prepare()
        {
            MethodBase m = TargetMethod();
            Plugin.Log("click guard: " + (m != null ? m.DeclaringType?.Name + ".Process" : "not found"));
            return m != null;
        }

        private static bool Prefix() => !Plugin.MouseOver;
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
            if (m != null && m.IsStatic && m.GetParameters().Length == 0)
            {
                m.Invoke(null, null);
            }
        }

        /// <summary>A game text field (chat, sign, waypoint name) has the keyboard; our own field does not count here.</summary>
        public static bool InputFieldFocused()
        {
            if (Plugin.TextFocused)
            {
                return true;
            }
            try
            {
                return InputFocused != null && InputFocused.IsStatic && InputFocused.GetParameters().Length == 0 && InputFocused.Invoke(null, null) is bool b && b;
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

    /// <summary>Whether the game's map (MapFrame) is open.</summary>
    internal static class MapState
    {
        private static readonly Type MapType = AccessTools.TypeByName("MapFrame");
        private static readonly Type CanvasGroupType = AccessTools.TypeByName("UnityEngine.CanvasGroup");
        private static Behaviour frame;
        private static MemberInfo openMember;
        private static bool openSearched;
        private static float nextFind;

        public static bool IsOpen()
        {
            if (MapType == null)
            {
                return false;
            }
            if (frame == null && Time.realtimeSinceStartup >= nextFind)
            {
                nextFind = Time.realtimeSinceStartup + 2f;
                frame = Resources.FindObjectsOfTypeAll(MapType).OfType<Behaviour>().FirstOrDefault(b => b != null && b.gameObject.scene.IsValid());
                if (frame != null && !openSearched)
                {
                    openSearched = true;
                    string[] names = { "isopen", "open", "opened", "isframeopen", "isvisible", "visible", "isshown", "shown" };
                    List<MemberInfo> bools = Reflect.Members(frame.GetType()).Where(m => Reflect.TypeOf(m) == typeof(bool)).ToList();
                    openMember = names.Select(n => bools.FirstOrDefault(m => m.Name.ToLowerInvariant().TrimStart('_').Replace("m_", "") == n)).FirstOrDefault(m => m != null);
                    Plugin.Log($"map frame found; open flag: {openMember?.DeclaringType?.Name}.{openMember?.Name ?? "- (uses active state)"}");
                }
            }
            if (frame == null || !frame.isActiveAndEnabled)
            {
                return false;
            }
            if (openMember != null && Reflect.Value(openMember, frame) is bool open && !open)
            {
                return false;
            }
            if (CanvasGroupType != null)
            {
                Component group = frame.GetComponent(CanvasGroupType);
                if (group != null && CanvasGroupType.GetProperty("alpha")?.GetValue(group) is float alpha && alpha < 0.01f)
                {
                    return false;
                }
            }
            return true;
        }

        public static string Describe() => MapType == null ? "MapFrame type not found"
            : frame == null ? "map frame not found yet" : $"{IsOpen()} (active={frame.isActiveAndEnabled}, flag={openMember?.Name ?? "-"})";
    }

    /// <summary>Folders of every world and the chosen show/hide method, in &lt;user data&gt;/WaypointFolders/.</summary>
    internal static class Store
    {
        private static string Dir => Path.Combine(Application.persistentDataPath, Plugin.Name);

        public static FolderTree Load(string world)
        {
            try
            {
                string file = Path.Combine(Dir, WorldFile.Name(world));
                return File.Exists(file) && new FileInfo(file).Length < 1024 * 1024 ? FolderTree.Parse(File.ReadAllText(file)) : new FolderTree();
            }
            catch (Exception e)
            {
                Plugin.Warn("could not read folders: " + e.Message);
                return new FolderTree();
            }
        }

        public static void Save(string world, FolderTree tree)
        {
            try
            {
                Directory.CreateDirectory(Dir);
                string file = Path.Combine(Dir, WorldFile.Name(world));
                File.WriteAllText(file + ".tmp", "# world: " + (world ?? "?").Replace("\n", " ") + "\n" + tree.Write());
                if (File.Exists(file))
                {
                    File.Delete(file);
                }
                File.Move(file + ".tmp", file);
            }
            catch (Exception e)
            {
                Plugin.Warn("could not save folders: " + e.Message);
            }
        }

        public static int LoadSetter(string version)
        {
            try
            {
                string file = Path.Combine(Dir, "show-hide-method.txt");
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

        public static void SaveSetter(string version, int index)
        {
            try
            {
                Directory.CreateDirectory(Dir);
                File.WriteAllText(Path.Combine(Dir, "show-hide-method.txt"), version + "\t" + index);
            }
            catch (Exception e)
            {
                Plugin.Warn("could not save show-hide-method.txt: " + e.Message);
            }
        }
    }

    /// <summary>
    /// The folder panel. Shown next to the map (or with the hotkey), it lists the game's waypoints in the player's
    /// folders. Folders can be made, renamed, nested, ordered, collapsed, deleted and shown/hidden as a whole.
    /// </summary>
    internal sealed class FolderBehaviour : MonoBehaviour
    {
        private const float RefreshSeconds = 1f;
        /// <summary>Time the game gets to apply a show/hide before the mod calls the method failed.</summary>
        private const float VerifySeconds = 4f;
        private const string RenameControl = "wf-rename";

        private static FolderBehaviour instance;

        private WaypointApi api;
        private FolderTree tree = new FolderTree();
        private string world;
        private bool inWorld;
        private List<GameWaypoint> waypoints = new List<GameWaypoint>();
        private float nextRefresh;

        private bool mapOpen;
        private bool hiddenInMap;
        private bool manualOpen;
        private bool cursorTaken;
        private bool shown;

        private readonly Dictionary<string, (bool desired, float since)> pending = new Dictionary<string, (bool, float)>(StringComparer.Ordinal);
        private int settersTried;

        // UI state
        private Rect window;
        private bool placed;
        private float scale = 1f;
        private Vector2 scroll;
        private string status = "";
        private string actionsFor;
        private string renaming;
        private string renameText = "";
        private bool focusRename;
        private string confirmDelete;
        private readonly HashSet<string> selected = new HashSet<string>(StringComparer.Ordinal);
        private enum Pick { None, Waypoints, Folder }
        private Pick picking;
        private string pickFolder;
        private bool looseCollapsed;
        private GUIStyle folderStyle, waypointStyle, selectedStyle, smallStyle;

        public static FolderBehaviour Ensure()
        {
            if (instance == null)
            {
                var go = new GameObject(Plugin.Name);
                DontDestroyOnLoad(go);
                instance = go.AddComponent<FolderBehaviour>();
            }
            return instance;
        }

        public void OnWorldLoaded()
        {
            api = WaypointApi.Create(Store.LoadSetter(GameVersion.Get()));
            Plugin.Log(api?.Description ?? "waypoint api not available");
            world = World.Current();
            tree = Store.Load(world);
            Plugin.Log($"world: {world ?? "?"}, {tree.Folders.Count} folders");
            inWorld = true;
            waypoints = new List<GameWaypoint>();
            pending.Clear();
            selected.Clear();
            settersTried = 0;
            nextRefresh = 0;
            status = "";
        }

        private void Update()
        {
            try
            {
                if (!inWorld)
                {
                    return;
                }
                bool nowMap = MapState.IsOpen();
                if (nowMap != mapOpen)
                {
                    mapOpen = nowMap;
                    hiddenInMap = false;
                    if (mapOpen && manualOpen)
                    {
                        SetManual(false); // the map gives the cursor now
                    }
                }
                if (Input.GetKeyDown(Game.Setting(Config.Input.toggleKey, KeyCode.Keypad2)) && !Game.InputFieldFocused())
                {
                    if (mapOpen && Game.Setting(Config.Panel.openWithMap, true))
                    {
                        hiddenInMap = !hiddenInMap;
                    }
                    else
                    {
                        SetManual(!manualOpen);
                    }
                }
                bool nowShown = manualOpen || (mapOpen && Game.Setting(Config.Panel.openWithMap, true) && !hiddenInMap);
                if (nowShown != shown)
                {
                    shown = nowShown;
                    placed = false;
                    nextRefresh = 0;
                    if (!shown)
                    {
                        EndTyping();
                        actionsFor = null;
                        confirmDelete = null;
                        picking = Pick.None;
                    }
                }
                Vector2 mouse = Input.mousePosition;
                Plugin.MouseOver = shown && window.Contains(new Vector2(mouse.x, Screen.height - mouse.y) / scale);
                if (!shown)
                {
                    Plugin.TextFocused = false;
                }
                if ((shown || pending.Count > 0) && Time.realtimeSinceStartup >= nextRefresh)
                {
                    nextRefresh = Time.realtimeSinceStartup + RefreshSeconds;
                    Refresh();
                }
            }
            catch (Exception e)
            {
                Plugin.Warn($"update failed: {e}");
                nextRefresh = Time.realtimeSinceStartup + 10f;
            }
        }

        private void SetManual(bool open)
        {
            manualOpen = open;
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

        private void Refresh()
        {
            if (api == null || !api.Ready)
            {
                return;
            }
            waypoints = api.Read();
            selected.RemoveWhere(k => waypoints.All(w => w.Key != k));
            Verify();
        }

        /// <summary>Checks that the game applied what was sent; switches to the next method when it did not.</summary>
        private void Verify()
        {
            if (pending.Count == 0)
            {
                return;
            }
            if (!api.CanRead)
            {
                pending.Clear();
                return;
            }
            float now = Time.realtimeSinceStartup;
            var failed = new List<(GameWaypoint w, bool desired)>();
            foreach (KeyValuePair<string, (bool desired, float since)> p in pending.ToList())
            {
                GameWaypoint w = waypoints.FirstOrDefault(x => x.Key == p.Key);
                if (w == null || w.Visible == p.Value.desired)
                {
                    pending.Remove(p.Key);
                }
                else if (now - p.Value.since > VerifySeconds)
                {
                    pending.Remove(p.Key);
                    failed.Add((w, p.Value.desired));
                }
            }
            if (failed.Count == 0)
            {
                if (pending.Count == 0 && settersTried > 0)
                {
                    Store.SaveSetter(GameVersion.Get(), api.SetterIndex);
                    settersTried = 0;
                }
                return;
            }
            Plugin.Warn($"{failed.Count} waypoint(s) did not change via {api.Current?.Describe()}");
            if (settersTried + 1 < api.SetterCount)
            {
                settersTried++;
                api.NextSetter();
                status = string.Format(Text.TryingOther, api.SetterIndex + 1, api.SetterCount);
                foreach ((GameWaypoint w, bool desired) in failed)
                {
                    Send(w, desired);
                }
            }
            else
            {
                settersTried = 0;
                status = Text.CannotShowHide;
            }
        }

        private void Send(GameWaypoint w, bool visible)
        {
            if (w.Visible == visible)
            {
                return;
            }
            string error = api.SetVisible(w, visible);
            if (error != null)
            {
                status = string.Format(Text.ShowHideFailed, error);
                return;
            }
            pending[w.Key] = (visible, Time.realtimeSinceStartup);
            if (!api.CanRead)
            {
                w.Visible = visible;
            }
        }

        private void SetVisible(IEnumerable<GameWaypoint> list, bool visible)
        {
            if (api == null)
            {
                return;
            }
            foreach (GameWaypoint w in list.ToList())
            {
                Send(w, visible);
            }
            nextRefresh = Time.realtimeSinceStartup + 0.3f;
        }

        private void Save() => Store.Save(world, tree);

        private void EndTyping()
        {
            renaming = null;
            Plugin.TextFocused = false;
            GUIUtility.keyboardControl = 0;
        }

        private IEnumerable<GameWaypoint> In(string folderId) =>
            waypoints.Where(w => tree.FolderOf(w.Key) == folderId).OrderBy(w => w.Name, StringComparer.CurrentCultureIgnoreCase);

        private List<GameWaypoint> InSubtree(string folderId)
        {
            HashSet<string> ids = tree.Subtree(folderId);
            return waypoints.Where(w => { string f = tree.FolderOf(w.Key); return f != null && ids.Contains(f); }).ToList();
        }

        // ---------- Window (Unity IMGUI) ----------

        private void OnGUI()
        {
            if (!shown)
            {
                return;
            }
            scale = Mathf.Max(1f, Screen.height / 1080f);
            Matrix4x4 old = GUI.matrix;
            GUI.matrix = Matrix4x4.Scale(new Vector3(scale, scale, 1f));
            if (!placed)
            {
                placed = true;
                float w = 440f, h = Mathf.Min(Screen.height / scale * 0.8f, 760f);
                float x = Game.Setting(Config.Panel.leftSide, false) ? 16f : Screen.width / scale - w - 16f;
                window = new Rect(x, 70f, w, h);
            }
            Styles();
            window = GUI.Window(0x57504644, window, DrawWindow, Text.Title);
            GUI.matrix = old;
        }

        private void Styles()
        {
            if (folderStyle != null)
            {
                return;
            }
            folderStyle = new GUIStyle(GUI.skin.label) { fontStyle = FontStyle.Bold, wordWrap = false, clipping = TextClipping.Clip };
            waypointStyle = new GUIStyle(GUI.skin.label) { wordWrap = false, clipping = TextClipping.Clip };
            selectedStyle = new GUIStyle(waypointStyle);
            selectedStyle.normal.textColor = new Color(1f, 0.85f, 0.3f);
            selectedStyle.hover.textColor = selectedStyle.normal.textColor;
            smallStyle = new GUIStyle(GUI.skin.label) { fontSize = Math.Max(9, GUI.skin.label.fontSize - 2), wordWrap = true };
        }

        private void DrawWindow(int id)
        {
            bool changed = false;
            HandleRenameKeys(ref changed);

            if (api == null || !api.Ready)
            {
                GUILayout.Label(Text.NoApi, smallStyle);
            }

            GUILayout.BeginHorizontal();
            if (GUILayout.Button(Text.NewFolder))
            {
                StartRename(tree.Add(Text.NewFolderName, null), Text.NewFolderName);
                changed = true;
            }
            if (GUILayout.Button(Text.ShowAll))
            {
                SetVisible(waypoints, true);
            }
            if (GUILayout.Button(Text.HideAll))
            {
                SetVisible(waypoints, false);
            }
            GUILayout.EndHorizontal();

            if (selected.Count > 0 && picking == Pick.None)
            {
                GUILayout.BeginHorizontal();
                GUILayout.Label(string.Format(Text.Selected, selected.Count));
                if (GUILayout.Button(Text.MoveTo))
                {
                    picking = Pick.Waypoints;
                }
                if (GUILayout.Button(Text.ClearSelection, GUILayout.Width(110)))
                {
                    selected.Clear();
                }
                GUILayout.EndHorizontal();
            }
            else if (picking == Pick.None)
            {
                GUILayout.Label(Text.Hint, smallStyle);
            }

            scroll = GUILayout.BeginScrollView(scroll);
            if (picking != Pick.None)
            {
                DrawPicker(ref changed);
            }
            else
            {
                DrawTree(ref changed);
            }
            GUILayout.EndScrollView();

            if (!string.IsNullOrEmpty(status))
            {
                GUILayout.Label(status, smallStyle);
            }
            GUILayout.BeginHorizontal();
            if (api != null && api.SetterCount > 1)
            {
                if (GUILayout.Button(string.Format(Text.Method, api.SetterIndex + 1, api.SetterCount)))
                {
                    api.NextSetter();
                    Store.SaveSetter(GameVersion.Get(), api.SetterIndex);
                    status = api.Current?.Describe();
                }
            }
            if (GUILayout.Button(Text.Diagnose))
            {
                try
                {
                    status = string.Format(Text.DiagnoseWritten, Diagnose.Write(api, waypoints));
                }
                catch (Exception e)
                {
                    status = e.Message;
                }
            }
            if (GUILayout.Button(Text.Close))
            {
                if (manualOpen)
                {
                    SetManual(false);
                }
                else
                {
                    hiddenInMap = true;
                }
            }
            GUILayout.EndHorizontal();

            if (changed)
            {
                Save();
            }
            Plugin.TextFocused = renaming != null && GUI.GetNameOfFocusedControl() == RenameControl;
            GUI.DragWindow(new Rect(0, 0, 10000, 22));
        }

        private void DrawTree(ref bool changed)
        {
            var hiddenUnder = new HashSet<string>(StringComparer.Ordinal);
            foreach ((Folder f, int depth) in tree.Flatten())
            {
                if (f.ParentId != null && (hiddenUnder.Contains(f.ParentId) || tree.Get(f.ParentId).Collapsed))
                {
                    hiddenUnder.Add(f.Id);
                    continue;
                }
                DrawFolder(f, depth, ref changed);
                if (!f.Collapsed)
                {
                    foreach (GameWaypoint w in In(f.Id))
                    {
                        DrawWaypoint(w, depth + 1);
                    }
                }
            }

            List<GameWaypoint> loose = In(null).ToList();
            GUILayout.Space(6);
            GUILayout.BeginHorizontal();
            if (GUILayout.Button(looseCollapsed ? "+" : "-", GUILayout.Width(22)))
            {
                looseCollapsed = !looseCollapsed;
            }
            DrawEye(loose);
            GUILayout.Label($"{Text.NoFolder} ({loose.Count})", folderStyle);
            GUILayout.EndHorizontal();
            if (!looseCollapsed)
            {
                foreach (GameWaypoint w in loose)
                {
                    DrawWaypoint(w, 1);
                }
            }
            if (waypoints.Count == 0 && api != null && api.Ready)
            {
                GUILayout.Label(Text.NoWaypoints, smallStyle);
            }
        }

        private void DrawFolder(Folder f, int depth, ref bool changed)
        {
            List<GameWaypoint> inside = InSubtree(f.Id);
            GUILayout.BeginHorizontal();
            GUILayout.Space(depth * 16);
            if (GUILayout.Button(f.Collapsed ? "+" : "-", GUILayout.Width(22)))
            {
                f.Collapsed = !f.Collapsed;
                changed = true;
            }
            DrawEye(inside);
            if (renaming == f.Id)
            {
                GUI.SetNextControlName(RenameControl);
                renameText = GUILayout.TextField(renameText, FolderTree.MaxNameLength, GUILayout.MinWidth(120));
                if (focusRename)
                {
                    focusRename = false;
                    GUI.FocusControl(RenameControl);
                }
                if (GUILayout.Button(Text.Ok, GUILayout.Width(40)))
                {
                    CommitRename(ref changed);
                }
            }
            else
            {
                if (GUILayout.Button($"{f.Name} ({inside.Count})", folderStyle, GUILayout.MinWidth(80)))
                {
                    f.Collapsed = !f.Collapsed;
                    changed = true;
                }
            }
            GUILayout.FlexibleSpace();
            if (GUILayout.Button("...", GUILayout.Width(32)))
            {
                actionsFor = actionsFor == f.Id ? null : f.Id;
                confirmDelete = null;
            }
            GUILayout.EndHorizontal();

            if (confirmDelete == f.Id)
            {
                GUILayout.BeginHorizontal();
                GUILayout.Space(depth * 16 + 26);
                GUILayout.Label(string.Format(Text.ConfirmDelete, f.Name), smallStyle, GUILayout.MaxWidth(260));
                if (GUILayout.Button(Text.Yes, GUILayout.Width(50)))
                {
                    tree.Delete(f.Id);
                    confirmDelete = null;
                    actionsFor = null;
                    changed = true;
                }
                if (GUILayout.Button(Text.No, GUILayout.Width(50)))
                {
                    confirmDelete = null;
                }
                GUILayout.EndHorizontal();
            }
            else if (actionsFor == f.Id)
            {
                GUILayout.BeginHorizontal();
                GUILayout.Space(depth * 16 + 26);
                if (GUILayout.Button(Text.Rename))
                {
                    StartRename(f.Id, f.Name);
                    actionsFor = null;
                }
                if (GUILayout.Button(Text.Subfolder))
                {
                    f.Collapsed = false;
                    StartRename(tree.Add(Text.NewFolderName, f.Id), Text.NewFolderName);
                    actionsFor = null;
                    changed = true;
                }
                if (GUILayout.Button("^", GUILayout.Width(26)))
                {
                    changed |= tree.MoveSibling(f.Id, -1);
                }
                if (GUILayout.Button("v", GUILayout.Width(26)))
                {
                    changed |= tree.MoveSibling(f.Id, 1);
                }
                if (GUILayout.Button(Text.Move))
                {
                    picking = Pick.Folder;
                    pickFolder = f.Id;
                    actionsFor = null;
                }
                if (GUILayout.Button(Text.Delete))
                {
                    confirmDelete = f.Id;
                }
                GUILayout.EndHorizontal();
            }
        }

        private void DrawWaypoint(GameWaypoint w, int depth)
        {
            GUILayout.BeginHorizontal();
            GUILayout.Space(depth * 16 + 4);
            bool now = GUILayout.Toggle(w.Visible, "", GUILayout.Width(22));
            if (now != w.Visible)
            {
                SetVisible(new[] { w }, now);
            }
            Rect swatch = GUILayoutUtility.GetRect(12, 12, GUILayout.Width(12), GUILayout.Height(12));
            if (w.Color.HasValue && Event.current.type == EventType.Repaint)
            {
                Color old = GUI.color;
                GUI.color = w.Color.Value;
                GUI.DrawTexture(new Rect(swatch.x, swatch.y + 4, 12, 12), Texture2D.whiteTexture);
                GUI.color = old;
            }
            bool isSelected = selected.Contains(w.Key);
            string label = (isSelected ? "> " : "") + w.Name + (w.Shared ? " " + Text.SharedMark : "");
            if (GUILayout.Button(label, isSelected ? selectedStyle : waypointStyle, GUILayout.MinWidth(80)))
            {
                if (!selected.Remove(w.Key))
                {
                    selected.Add(w.Key);
                }
            }
            GUILayout.FlexibleSpace();
            GUILayout.EndHorizontal();
        }

        /// <summary>Show/hide box for a group of waypoints: ticked = all shown, "~" = some shown.</summary>
        private void DrawEye(List<GameWaypoint> group)
        {
            int state = Visibility.Of(group.Select(w => w.Visible));
            GUI.enabled = state != Visibility.Empty;
            bool now = GUILayout.Toggle(state == Visibility.All, state == Visibility.Mixed ? "~" : "", GUILayout.Width(state == Visibility.Mixed ? 34 : 22));
            GUI.enabled = true;
            if (now != (state == Visibility.All))
            {
                SetVisible(group, now);
            }
        }

        private void DrawPicker(ref bool changed)
        {
            Folder moving = picking == Pick.Folder ? tree.Get(pickFolder) : null;
            GUILayout.Label(moving != null ? string.Format(Text.PickForFolder, moving.Name) : string.Format(Text.PickForWaypoints, selected.Count), folderStyle);
            string target = "";
            if (GUILayout.Button(moving != null ? Text.TopLevel : Text.NoFolder))
            {
                target = null;
            }
            foreach ((Folder f, int depth) in tree.Flatten())
            {
                GUILayout.BeginHorizontal();
                GUILayout.Space(depth * 16);
                GUI.enabled = moving == null || !tree.IsInside(f.Id, moving.Id);
                if (GUILayout.Button(f.Name))
                {
                    target = f.Id;
                }
                GUI.enabled = true;
                GUILayout.EndHorizontal();
            }
            if (GUILayout.Button(Text.Cancel))
            {
                picking = Pick.None;
                return;
            }
            if (target == "")
            {
                return;
            }
            if (moving != null)
            {
                tree.SetParent(moving.Id, target);
                if (target != null)
                {
                    tree.Get(target).Collapsed = false;
                }
            }
            else
            {
                foreach (string key in selected)
                {
                    tree.Put(key, target);
                }
                selected.Clear();
                if (target != null)
                {
                    for (Folder f = tree.Get(target); f != null; f = tree.Get(f.ParentId))
                    {
                        f.Collapsed = false;
                    }
                }
            }
            picking = Pick.None;
            changed = true;
        }

        private void StartRename(string folderId, string current)
        {
            if (folderId == null)
            {
                status = Text.TooManyFolders;
                return;
            }
            renaming = folderId;
            renameText = current;
            focusRename = true;
        }

        private void CommitRename(ref bool changed)
        {
            if (renaming != null)
            {
                changed |= tree.Rename(renaming, renameText);
            }
            EndTyping();
        }

        private void HandleRenameKeys(ref bool changed)
        {
            Event e = Event.current;
            if (renaming == null || e.type != EventType.KeyDown || GUI.GetNameOfFocusedControl() != RenameControl)
            {
                return;
            }
            if (e.keyCode == KeyCode.Return || e.keyCode == KeyCode.KeypadEnter)
            {
                CommitRename(ref changed);
                e.Use();
            }
            else if (e.keyCode == KeyCode.Escape)
            {
                EndTyping();
                e.Use();
            }
        }

        private void OnDestroy()
        {
            Plugin.MouseOver = false;
            Plugin.TextFocused = false;
            if (cursorTaken)
            {
                SetManual(false);
            }
        }
    }

    /// <summary>Name of the loaded world (save), so every world keeps its own folders. Null when the game does not show it.</summary>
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

        public static string Title => De ? "Wegpunkt-Ordner" : "Waypoint Folders";
        public static string NewFolder => De ? "Neuer Ordner" : "New folder";
        public static string NewFolderName => De ? "Neuer Ordner" : "New folder";
        public static string ShowAll => De ? "Alle zeigen" : "Show all";
        public static string HideAll => De ? "Alle ausblenden" : "Hide all";
        public static string Hint => De ? "Wegpunkt anklicken = markieren, dann verschieben. Haken = ein-/ausblenden, \"...\" = Ordner bearbeiten."
            : "Click waypoints to mark them, then move them. Tick = show/hide, \"...\" = edit folder.";
        public static string Selected => De ? "{0} markiert" : "{0} marked";
        public static string MoveTo => De ? "Verschieben nach ..." : "Move to ...";
        public static string ClearSelection => De ? "Aufheben" : "Unmark";
        public static string NoFolder => De ? "Ohne Ordner" : "No folder";
        public static string TopLevel => De ? "Oberste Ebene" : "Top level";
        public static string PickForWaypoints => De ? "Ziel für {0} Wegpunkt(e):" : "Target for {0} waypoint(s):";
        public static string PickForFolder => De ? "Ordner \"{0}\" verschieben nach:" : "Move folder \"{0}\" to:";
        public static string Cancel => De ? "Abbrechen" : "Cancel";
        public static string Rename => De ? "Umbenennen" : "Rename";
        public static string Subfolder => De ? "+ Unterordner" : "+ Subfolder";
        public static string Move => De ? "Verschieben" : "Move";
        public static string Delete => De ? "Löschen" : "Delete";
        public static string ConfirmDelete => De ? "\"{0}\" löschen? Inhalt rutscht eine Ebene hoch." : "Delete \"{0}\"? Its content moves one level up.";
        public static string Yes => De ? "Ja" : "Yes";
        public static string No => De ? "Nein" : "No";
        public static string Ok => "OK";
        public static string SharedMark => De ? "(geteilt)" : "(shared)";
        public static string NoWaypoints => De ? "Keine Wegpunkte gefunden. Falls du welche hast: Diagnose klicken." : "No waypoints found. If you have some: click Diagnose.";
        public static string NoApi => De ? "Die Wegpunkte des Spiels wurden nicht gefunden (Spiel-Update?). Diagnose klicken." : "The game's waypoints were not found (game update?). Click Diagnose.";
        public static string TooManyFolders => De ? "Zu viele Ordner." : "Too many folders.";
        public static string TryingOther => De ? "Ein-/Ausblenden hat nicht gewirkt, versuche Methode {0} von {1} ..." : "Show/hide did not work, trying method {0} of {1} ...";
        public static string CannotShowHide => De ? "Ein-/Ausblenden klappt mit keiner Methode. Bitte Diagnose klicken." : "Show/hide works with no method. Please click Diagnose.";
        public static string ShowHideFailed => De ? "Ein-/Ausblenden fehlgeschlagen: {0}" : "Show/hide failed: {0}";
        public static string Method => De ? "Methode {0}/{1}" : "Method {0}/{1}";
        public static string Diagnose => "Diagnose";
        public static string DiagnoseWritten => De ? "Diagnose geschrieben: {0}" : "Diagnose written: {0}";
        public static string Close => De ? "Schließen" : "Close";
    }
}
