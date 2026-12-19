using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Reflection;
using HarmonyLib;
using TMPro;
using UnityEngine;
using UnityEngine.Events;
using UnityEngine.EventSystems;
using UnityEngine.UI;

namespace WaypointFolders
{
    internal static class Plugin
    {
        public const string Name = "WaypointFolders";

        public static void Log(string message) => Debug.Log($"[{Name}] {message}");
        public static void Warn(string message) => Debug.LogWarning($"[{Name}] {message}");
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
                FolderList.Ensure().OnWorldLoaded();
            }
            catch (Exception e)
            {
                Plugin.Warn($"start failed: {e}");
            }
        }
    }

    /// <summary>The game added, changed or removed a waypoint entry: sort the list again right away.</summary>
    [HarmonyPatch]
    internal static class EntryChangedPatch
    {
        private static IEnumerable<MethodBase> TargetMethods()
        {
            foreach (string name in new[] { "WaypointFrame:generateNewWaypointEntry", "WaypointFrame:removeWaypointEntry", "WaypointFrameManager:refreshWaypointAfterUpdate" })
            {
                MethodBase m = AccessTools.Method(name);
                if (m != null)
                {
                    yield return m;
                }
            }
        }

        private static void Postfix() => FolderList.MarkDirty();
    }

    /// <summary>Folders of every world, in &lt;user data&gt;/WaypointFolders/.</summary>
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
    }

    /// <summary>
    /// Folders inside the game's own waypoint list of the map window. A folder is a row made from the game's waypoint
    /// row (same look): name, waypoint count, delete / rename / show-hide buttons. The game's waypoint rows stay the
    /// game's own; the mod only orders them under their folder, indents them and hides the rows of a collapsed
    /// folder. Waypoints and folders are moved by dragging them onto a folder (or onto free space: out of the folder).
    /// </summary>
    internal sealed class FolderList : MonoBehaviour
    {
        private const float IndentPx = 22f;
        private const float DragThresholdPx = 10f;
        private static readonly Color FolderColor = new Color(0.96f, 0.58f, 0.12f);

        private static FolderList instance;

        private FolderTree tree = new FolderTree();
        private string world;
        private bool inWorld;
        private bool dirty = true;
        private float nextArrange;

        // the game's list
        private WaypointFrame frame;
        private Transform container;
        private ScrollRect scroll;
        private Canvas canvas;
        private GameObject newFolderRow;
        private readonly Dictionary<string, FolderRow> rows = new Dictionary<string, FolderRow>(StringComparer.Ordinal);
        private readonly Dictionary<int, int> basePadding = new Dictionary<int, int>();
        private readonly Dictionary<int, float> barX = new Dictionary<int, float>();

        // renaming
        private FolderRow renaming;
        private GameObject renameField;

        // mouse: press, then drag when it moves far enough
        private RectTransform pressed;
        private Vector2 pressPos;
        private bool dragging;
        private GameObject ghost;
        private CanvasGroup pressedGroup;
        private bool pressedGroupAdded;
        private float pressedAlpha;
        private FolderRow dropHighlight;

        private sealed class FolderRow
        {
            public string FolderId;
            public GameObject Go;
            public RectTransform Rect;
            public UIText Name;
            public UIText Info;
            public Image ColorBar;
            public Image Eye;
            public Image Arrow;
        }

        public static FolderList Ensure()
        {
            if (instance == null)
            {
                var go = new GameObject(Plugin.Name);
                DontDestroyOnLoad(go);
                instance = go.AddComponent<FolderList>();
            }
            return instance;
        }

        public static void MarkDirty()
        {
            if (instance != null)
            {
                instance.dirty = true;
            }
        }

        public void OnWorldLoaded()
        {
            Detach();
            world = World.Current();
            tree = Store.Load(world);
            inWorld = true;
            dirty = true;
            Plugin.Log($"world: {Describe()} ({world ?? "?"}), {tree.Folders.Count} folders");
        }

        private void Save() => Store.Save(world, tree);

        private static string Describe()
        {
            try
            {
                return GameRoot.getWorldName();
            }
            catch (Exception)
            {
                return "?";
            }
        }

        // ---------- per frame ----------

        private void Update()
        {
            if (!inWorld)
            {
                return;
            }
            try
            {
                WaypointFrame f = WaypointFrameManager.getWaypointFrame();
                if (f == null || !f.gameObject.activeInHierarchy)
                {
                    EndDrag(false);
                    return;
                }
                if (f != frame || container == null)
                {
                    Attach(f);
                }
                HandleMouse();
                if (dirty || Time.unscaledTime >= nextArrange)
                {
                    dirty = false;
                    nextArrange = Time.unscaledTime + 0.5f;
                    Arrange();
                }
            }
            catch (Exception e)
            {
                Plugin.Warn("update failed: " + e);
                nextArrange = Time.unscaledTime + 5f;
            }
        }

        private void Attach(WaypointFrame f)
        {
            Detach();
            frame = f;
            container = f.container_waypoints.transform;
            scroll = container.GetComponentInParent<ScrollRect>();
            canvas = container.GetComponentInParent<Canvas>();
            CreateNewFolderButton();
            dirty = true;
            Plugin.Log("attached to the waypoint list" + (scroll == null ? " (no scroll view found)" : ""));
        }

        private void Detach()
        {
            EndDrag(false);
            EndRename(false);
            foreach (FolderRow r in rows.Values)
            {
                if (r.Go != null)
                {
                    Destroy(r.Go);
                }
            }
            rows.Clear();
            basePadding.Clear();
            barX.Clear();
            if (newFolderRow != null)
            {
                Destroy(newFolderRow);
            }
            newFolderRow = null;
            frame = null;
            container = null;
        }

        // ---------- the list ----------

        /// <summary>Puts every row in its place: folders sorted by name, each followed by its waypoints (in the game's
        /// order), then the waypoints without folder. Rows inside a collapsed folder are hidden.</summary>
        private void Arrange()
        {
            Character me = GameRoot.getClientCharacter();
            if (container == null || me == null)
            {
                return;
            }
            var entries = new List<WaypointEntry>();
            foreach (Transform child in container)
            {
                WaypointEntry e = child.GetComponent<WaypointEntry>();
                if (e != null && (ghost == null || child.gameObject != ghost))
                {
                    entries.Add(e);
                }
            }
            SharedWaypointSystem system = SharedWaypointSystem.Get();
            if (system != null && system.getWaypointDict().Count > 0 && tree.Prune(k => ulong.TryParse(k, out ulong id) && system.getWaypointById(id) != null))
            {
                Save();
            }

            foreach (string gone in rows.Keys.Where(id => tree.Get(id) == null).ToList())
            {
                if (renaming != null && renaming.FolderId == gone)
                {
                    EndRename(false);
                }
                if (rows[gone].Go != null)
                {
                    Destroy(rows[gone].Go);
                }
                rows.Remove(gone);
            }

            var order = new List<Transform>();
            var hidden = new HashSet<string>(StringComparer.Ordinal);
            foreach ((Folder f, int depth) in tree.Flatten(true))
            {
                bool under = f.ParentId != null && (hidden.Contains(f.ParentId) || tree.Get(f.ParentId).Collapsed);
                if (under)
                {
                    hidden.Add(f.Id);
                }
                FolderRow row = Row(f.Id);
                if (row == null)
                {
                    continue;
                }
                HashSet<string> subtree = tree.Subtree(f.Id);
                List<ulong> inside = entries.Where(e => { string fo = tree.FolderOf(Key(e.waypointId)); return fo != null && subtree.Contains(fo); }).Select(e => e.waypointId).ToList();
                Show(row.Go, !under);
                FillRow(row, f, inside, me);
                Indent(row.Go, row.ColorBar, depth);
                order.Add(row.Go.transform);
                foreach (WaypointEntry e in entries.Where(e => tree.FolderOf(Key(e.waypointId)) == f.Id))
                {
                    Show(e.gameObject, !under && !f.Collapsed);
                    Indent(e.gameObject, e.uiImage_color, depth + 1);
                    order.Add(e.transform);
                }
            }
            foreach (WaypointEntry e in entries.Where(e => tree.FolderOf(Key(e.waypointId)) == null))
            {
                Show(e.gameObject, true);
                Indent(e.gameObject, e.uiImage_color, 0);
                order.Add(e.transform);
            }
            for (int i = 0; i < order.Count; i++)
            {
                if (order[i].GetSiblingIndex() != i)
                {
                    order[i].SetSiblingIndex(i);
                }
            }
        }

        private static string Key(ulong waypointId) => waypointId.ToString(System.Globalization.CultureInfo.InvariantCulture);

        private static void Show(GameObject go, bool on)
        {
            if (go.activeSelf != on)
            {
                go.SetActive(on);
            }
        }

        /// <summary>Indents a row by its layout padding (the game's row: HorizontalLayoutGroup, left 18) and moves its
        /// colour bar (outside the layout, at x 2) along.</summary>
        private void Indent(GameObject go, Image bar, int depth)
        {
            LayoutGroup group = go.GetComponent<LayoutGroup>();
            if (group == null || group.padding == null)
            {
                return;
            }
            int key = go.GetInstanceID();
            if (!basePadding.TryGetValue(key, out int baseLeft))
            {
                baseLeft = group.padding.left;
                basePadding[key] = baseLeft;
                if (bar != null)
                {
                    barX[key] = ((RectTransform)bar.transform).anchoredPosition.x;
                }
            }
            int left = baseLeft + Mathf.RoundToInt(depth * IndentPx);
            if (group.padding.left != left)
            {
                group.padding.left = left;
                if (bar != null && barX.TryGetValue(key, out float x))
                {
                    var rt = (RectTransform)bar.transform;
                    rt.anchoredPosition = new Vector2(x + depth * IndentPx, rt.anchoredPosition.y);
                }
                LayoutRebuilder.MarkLayoutForRebuild((RectTransform)go.transform);
            }
        }

        /// <summary>The row of a folder, made from the game's waypoint row the first time it is needed.</summary>
        private FolderRow Row(string folderId)
        {
            if (rows.TryGetValue(folderId, out FolderRow row) && row.Go != null)
            {
                return row;
            }
            if (ResourceDB.ui_waypointEntry == null)
            {
                return null;
            }
            GameObject go = Instantiate(ResourceDB.ui_waypointEntry, container);
            go.name = "WaypointFolder_" + folderId;
            WaypointEntry template = go.GetComponent<WaypointEntry>();
            row = new FolderRow
            {
                FolderId = folderId,
                Go = go,
                Rect = (RectTransform)go.transform,
                Name = template.uiText_description,
                Info = template.uiText_position,
                ColorBar = template.uiImage_color,
                Eye = template.uiImage_hideShowIcon,
                Arrow = template.uiImage_sharedIcon,
            };
            template.uiImage_nonSharedIcon.gameObject.SetActive(false);
            row.Arrow.gameObject.SetActive(true);
            row.Arrow.sprite = ResourceDB.resourceLinker != null ? ResourceDB.resourceLinker.sprite_waypointArrow : row.Arrow.sprite;
            template.uiRaycastTooltip_delete.setTooltipText(Text.DeleteTip);
            template.uiRaycastTooltip_edit.setTooltipText(Text.RenameTip);
            template.uiRaycastTooltip_toggleVisibility.setTooltipText(Text.EyeTip);
            Button delete = ButtonOf(template.uiRaycastTooltip_delete);
            Button edit = ButtonOf(template.uiRaycastTooltip_edit);
            Button eye = ButtonOf(template.uiRaycastTooltip_toggleVisibility);
            foreach (Button b in go.GetComponentsInChildren<Button>(true))
            {
                Rewire(b, b == delete ? () => DeleteFolder(folderId)
                    : b == edit ? () => StartRename(folderId)
                    : b == eye ? () => ToggleFolder(folderId)
                    : (UnityAction)null);
            }
            DestroyImmediate(template);
            rows[folderId] = row;
            return row;
        }

        private static Button ButtonOf(Component c) => c == null ? null : c.GetComponent<Button>() ?? c.GetComponentInParent<Button>();

        /// <summary>Takes the prefab's click targets (the game's waypoint row methods) off a button and sets ours.</summary>
        private static void Rewire(Button b, UnityAction action)
        {
            if (b == null)
            {
                return;
            }
            Button.ButtonClickedEvent ev = b.onClick;
            for (int i = 0; i < ev.GetPersistentEventCount(); i++)
            {
                ev.SetPersistentListenerState(i, UnityEventCallState.Off);
            }
            ev.RemoveAllListeners();
            if (action != null)
            {
                ev.AddListener(action);
            }
        }

        private void FillRow(FolderRow row, Folder f, List<ulong> inside, Character me)
        {
            if (renaming != row)
            {
                row.Name.setText("<b>" + Escape(f.Name) + "</b>");
            }
            row.Info.setText(inside.Count == 0 ? Text.Empty : string.Format(inside.Count == 1 ? Text.OneWaypoint : Text.Waypoints, inside.Count));
            row.ColorBar.color = dropHighlight == row ? Color.white : FolderColor;
            row.Arrow.color = FolderColor;
            row.Arrow.transform.localRotation = Quaternion.Euler(0f, 0f, f.Collapsed ? -90f : 180f);
            int state = Visibility.Of(inside.Select(id => me.isWaypointVisibleAtHud(id)));
            if (ResourceDB.resourceLinker != null)
            {
                row.Eye.sprite = state == Visibility.None ? ResourceDB.resourceLinker.sprite_waypointHide : ResourceDB.resourceLinker.sprite_waypointShow;
            }
            Color c = row.Eye.color;
            c.a = state == Visibility.Mixed || state == Visibility.Empty ? 0.45f : 1f;
            row.Eye.color = c;
        }

        private static string Escape(string s) => s.Replace("<", "<\u200B");

        // ---------- folder actions ----------

        private void CreateNewFolderButton()
        {
            WaypointFrameManager manager = frame.GetComponentInParent<WaypointFrameManager>();
            UIButton source = manager == null ? null : manager.GetComponentsInChildren<UIButton>(true).FirstOrDefault(b => Calls(b.button, "onClick_addNewWaypointPosition"))
                ?? manager?.GetComponentsInChildren<UIButton>(true).FirstOrDefault(b => Calls(b.button, "onClick_addNewWaypointCoordinates"));
            if (source == null || scroll == null)
            {
                Plugin.Warn("'new waypoint' button not found: no 'New folder' button");
                return;
            }
            Transform buttonRow = source.transform.parent;
            newFolderRow = Instantiate(buttonRow.gameObject, scroll.transform.parent);
            newFolderRow.name = "WaypointFolders_NewFolder";
            newFolderRow.transform.SetSiblingIndex(scroll.transform.GetSiblingIndex());
            UIButton[] buttons = newFolderRow.GetComponentsInChildren<UIButton>(true);
            UIButton keep = buttons.FirstOrDefault(b => b.name == source.name) ?? buttons.FirstOrDefault();
            foreach (UIButton b in buttons.Where(b => b != keep))
            {
                Destroy(b.gameObject);
            }
            if (keep != null)
            {
                keep.useStaticPOT = false;
                keep.tmp_text.text = Text.NewFolder;
                Rewire(keep.button, NewFolder);
            }
        }

        private static bool Calls(Button b, string method)
        {
            if (b == null)
            {
                return false;
            }
            for (int i = 0; i < b.onClick.GetPersistentEventCount(); i++)
            {
                if (b.onClick.GetPersistentMethodName(i) == method)
                {
                    return true;
                }
            }
            return false;
        }

        private void NewFolder()
        {
            string id = tree.Add(Text.NewFolder, null);
            if (id == null)
            {
                return;
            }
            Save();
            Arrange();
            StartRename(id);
        }

        private void DeleteFolder(string folderId)
        {
            tree.Delete(folderId);
            Save();
            dirty = true;
        }

        /// <summary>Shows every waypoint of the folder (and its subfolders), or hides them all when all are shown,
        /// the same way the game's eye button does it for one waypoint.</summary>
        private void ToggleFolder(string folderId)
        {
            Character me = GameRoot.getClientCharacter();
            SharedWaypointSystem system = SharedWaypointSystem.Get();
            if (me == null || system == null)
            {
                return;
            }
            HashSet<string> subtree = tree.Subtree(folderId);
            List<ulong> ids = system.getWaypointDict().Keys
                .Where(id => { string f = tree.FolderOf(Key(id)); return f != null && subtree.Contains(f) && system.canClientSeeWaypoint(system.getWaypointById(id)); })
                .ToList();
            bool show = Visibility.Of(ids.Select(me.isWaypointVisibleAtHud)) != Visibility.All;
            foreach (ulong id in ids.Where(id => me.isWaypointVisibleAtHud(id) != show))
            {
                GameRoot.addLockstepEvent(new Character.ToggleWaypointVisibility(me.usernameHash, id, show));
            }
            dirty = true;
        }

        private void ToggleCollapsed(string folderId)
        {
            Folder f = tree.Get(folderId);
            if (f != null)
            {
                f.Collapsed = !f.Collapsed;
                Save();
                dirty = true;
            }
        }

        // ---------- renaming: the game's own text field (from the waypoint edit window) in the row ----------

        private void StartRename(string folderId)
        {
            EndRename(true);
            FolderRow row = Row(folderId);
            WaypointFrameManager manager = frame == null ? null : frame.GetComponentInParent<WaypointFrameManager>();
            UIInputField source = manager?.inputFrame != null ? manager.inputFrame.uiInput_editDescription : null;
            if (row == null || source == null)
            {
                Plugin.Warn("no text field to copy: cannot rename");
                return;
            }
            renaming = row;
            Transform nameT = row.Name.transform;
            renameField = Instantiate(source.gameObject, nameT.parent);
            renameField.name = "WaypointFolders_Rename";
            renameField.transform.SetSiblingIndex(nameT.GetSiblingIndex());
            renameField.SetActive(true);
            nameT.gameObject.SetActive(false);
            UIInputField ui = renameField.GetComponent<UIInputField>();
            ui.returnEvent = new UnityEvent();
            TMP_InputField input = ui.tmp_inputField;
            // The copy still points at the edit window (confirm, cancel): take every event off it.
            input.onEndEdit = new TMP_InputField.SubmitEvent();
            input.onSubmit = new TMP_InputField.SubmitEvent();
            input.onValueChanged = new TMP_InputField.OnChangeEvent();
            input.onSelect = new TMP_InputField.SelectionEvent();
            input.onDeselect = new TMP_InputField.SelectionEvent();
            input.characterLimit = FolderTree.MaxNameLength;
            input.text = tree.Get(folderId)?.Name ?? "";
            input.onEndEdit.AddListener(_ => EndRename(!Input.GetKey(KeyCode.Escape)));
            EventSystem.current?.SetSelectedGameObject(input.gameObject);
            input.Select();
            input.ActivateInputField();
        }

        private void EndRename(bool keep)
        {
            FolderRow row = renaming;
            GameObject field = renameField;
            renaming = null;
            renameField = null;
            if (row == null)
            {
                return;
            }
            if (keep && field != null)
            {
                string text = field.GetComponent<UIInputField>()?.tmp_inputField?.text;
                if (tree.Rename(row.FolderId, text))
                {
                    Save();
                }
            }
            if (field != null)
            {
                Destroy(field);
            }
            if (row.Name != null)
            {
                row.Name.gameObject.SetActive(true);
            }
            dirty = true;
        }

        // ---------- mouse: click a folder to open/close it, drag rows onto folders ----------

        private Camera UiCamera => canvas == null || canvas.renderMode == RenderMode.ScreenSpaceOverlay ? null : canvas.worldCamera;

        private bool Over(RectTransform rt, Vector2 screen) => rt != null && RectTransformUtility.RectangleContainsScreenPoint(rt, screen, UiCamera);

        /// <summary>The visible row (folder or waypoint) under the mouse, null over buttons, text fields or outside.</summary>
        private RectTransform RowAt(Vector2 screen, bool ignoreButtons)
        {
            if (container == null || (scroll != null && !Over(scroll.viewport != null ? scroll.viewport : (RectTransform)scroll.transform, screen)))
            {
                return null;
            }
            foreach (Transform child in container)
            {
                if (!child.gameObject.activeInHierarchy || (ghost != null && child.gameObject == ghost))
                {
                    continue;
                }
                var rt = (RectTransform)child;
                if (!Over(rt, screen))
                {
                    continue;
                }
                // buttons and text fields inside the row handle their own clicks (the row itself is a button too)
                if (!ignoreButtons && child.GetComponentsInChildren<Selectable>().Any(s => s.transform != child && Over((RectTransform)s.transform, screen)))
                {
                    return null;
                }
                return rt;
            }
            return null;
        }

        private FolderRow FolderRowOf(Transform t) => t == null ? null : rows.Values.FirstOrDefault(r => r.Go == t.gameObject);

        private bool InList(Vector2 screen) => scroll != null && Over(scroll.viewport != null ? scroll.viewport : (RectTransform)scroll.transform, screen);

        private void HandleMouse()
        {
            Vector2 mouse = Input.mousePosition;
            if (Input.GetMouseButtonDown(0) && renaming == null)
            {
                pressed = RowAt(mouse, false);
                pressPos = mouse;
            }
            if (pressed != null && Input.GetMouseButton(0) && !dragging && (mouse - pressPos).magnitude > DragThresholdPx * (canvas != null ? canvas.scaleFactor : 1f))
            {
                StartDrag();
            }
            if (dragging)
            {
                MoveDrag(mouse);
            }
            if (Input.GetMouseButtonUp(0))
            {
                if (dragging)
                {
                    EndDrag(true);
                }
                else if (pressed != null && RowAt(mouse, false) == pressed)
                {
                    FolderRow row = FolderRowOf(pressed);
                    if (row != null)
                    {
                        ToggleCollapsed(row.FolderId);
                    }
                }
                pressed = null;
            }
        }

        private void StartDrag()
        {
            if (pressed == null || canvas == null)
            {
                return;
            }
            dragging = true;
            if (scroll != null)
            {
                scroll.StopMovement();
                scroll.enabled = false;
            }
            ghost = Instantiate(pressed.gameObject, canvas.transform);
            ghost.name = "WaypointFolders_Drag";
            foreach (WaypointEntry e in ghost.GetComponentsInChildren<WaypointEntry>(true))
            {
                Destroy(e);
            }
            CanvasGroup g = ghost.GetComponent<CanvasGroup>() ?? ghost.AddComponent<CanvasGroup>();
            g.alpha = 0.85f;
            g.blocksRaycasts = false;
            g.interactable = false;
            var rt = (RectTransform)ghost.transform;
            rt.anchorMin = rt.anchorMax = new Vector2(0.5f, 0.5f);
            rt.pivot = new Vector2(0.1f, 0.5f);
            rt.sizeDelta = pressed.rect.size;
            rt.localScale = pressed.lossyScale.x > 0 && canvas.transform.lossyScale.x > 0 ? Vector3.one * (pressed.lossyScale.x / canvas.transform.lossyScale.x) : Vector3.one;
            pressedGroup = pressed.GetComponent<CanvasGroup>();
            pressedGroupAdded = pressedGroup == null;
            if (pressedGroupAdded)
            {
                pressedGroup = pressed.gameObject.AddComponent<CanvasGroup>();
            }
            pressedAlpha = pressedGroup.alpha;
            pressedGroup.alpha = 0.35f;
            MoveDrag(Input.mousePosition);
        }

        private void MoveDrag(Vector2 mouse)
        {
            if (ghost != null && RectTransformUtility.ScreenPointToWorldPointInRectangle((RectTransform)canvas.transform, mouse, UiCamera, out Vector3 world))
            {
                ghost.transform.position = world;
            }
            FolderRow target = DropFolderRow(mouse);
            if (target != dropHighlight)
            {
                dropHighlight = target;
                dirty = true;
            }
            // scroll the list when the mouse is near its top or bottom edge
            RectTransform view = scroll == null ? null : (scroll.viewport != null ? scroll.viewport : (RectTransform)scroll.transform);
            if (view != null && scroll.content != null && RectTransformUtility.ScreenPointToLocalPointInRectangle(view, mouse, UiCamera, out Vector2 local))
            {
                Rect r = view.rect;
                float edge = Mathf.Min(40f, r.height / 4f);
                float extra = scroll.content.rect.height - r.height;
                if (extra > 1f && local.x >= r.xMin && local.x <= r.xMax)
                {
                    float step = 600f * Time.unscaledDeltaTime / extra;
                    if (local.y > r.yMax - edge && local.y <= r.yMax + edge)
                    {
                        scroll.verticalNormalizedPosition = Mathf.Clamp01(scroll.verticalNormalizedPosition + step);
                    }
                    else if (local.y < r.yMin + edge && local.y >= r.yMin - edge)
                    {
                        scroll.verticalNormalizedPosition = Mathf.Clamp01(scroll.verticalNormalizedPosition - step);
                    }
                }
            }
        }

        /// <summary>The folder a drop at this point goes into: the folder row under the mouse, or the folder of the
        /// waypoint row under it. Null = no folder (top level).</summary>
        private FolderRow DropFolderRow(Vector2 mouse)
        {
            RectTransform at = RowAt(mouse, true);
            if (at == null || at == pressed)
            {
                return null;
            }
            FolderRow row = FolderRowOf(at);
            if (row != null)
            {
                return row;
            }
            WaypointEntry e = at.GetComponent<WaypointEntry>();
            string folder = e != null ? tree.FolderOf(Key(e.waypointId)) : null;
            return folder != null ? Row(folder) : null;
        }

        private void EndDrag(bool drop)
        {
            if (!dragging)
            {
                pressed = null;
                return;
            }
            dragging = false;
            Vector2 mouse = Input.mousePosition;
            if (drop && pressed != null && InList(mouse))
            {
                FolderRow target = DropFolderRow(mouse);
                string targetId = target?.FolderId;
                FolderRow moving = FolderRowOf(pressed);
                WaypointEntry entry = pressed.GetComponent<WaypointEntry>();
                bool changed = false;
                if (moving != null && moving.FolderId != targetId)
                {
                    changed = tree.SetParent(moving.FolderId, targetId);
                }
                else if (entry != null && tree.FolderOf(Key(entry.waypointId)) != targetId)
                {
                    tree.Put(Key(entry.waypointId), targetId);
                    changed = true;
                }
                if (changed)
                {
                    for (Folder f = tree.Get(targetId); f != null; f = tree.Get(f.ParentId))
                    {
                        f.Collapsed = false;
                    }
                    Save();
                }
            }
            if (ghost != null)
            {
                Destroy(ghost);
            }
            ghost = null;
            if (pressedGroup != null)
            {
                if (pressedGroupAdded)
                {
                    Destroy(pressedGroup);
                }
                else
                {
                    pressedGroup.alpha = pressedAlpha;
                }
            }
            pressedGroup = null;
            if (scroll != null)
            {
                scroll.enabled = true;
            }
            dropHighlight = null;
            pressed = null;
            dirty = true;
        }
    }

    /// <summary>Name of the loaded world (save), so every world keeps its own folders. Null when it cannot be read.</summary>
    internal static class World
    {
        /// <summary>The playthrough id (a GUID kept in the save, the same for every save of one world and for
        /// multiplayer clients), or "name_identifier" of the world when an old save has none.</summary>
        public static string Current()
        {
            try
            {
                string id = GameRoot.getPlaythroughId();
                return !string.IsNullOrWhiteSpace(id) ? id : GameRoot.getWorldName() + "_" + GameRoot.getWorldIdentifier();
            }
            catch (Exception e)
            {
                Plugin.Warn("world name: " + e.Message);
                return null;
            }
        }
    }

    /// <summary>Texts: German when the system language is German, otherwise English.</summary>
    internal static class Text
    {
        private static readonly bool De = Application.systemLanguage == SystemLanguage.German;

        public static string NewFolder => De ? "Neuer Ordner" : "New Folder";
        public static string Empty => De ? "Leer, Wegpunkte hierher ziehen" : "Empty, drag waypoints here";
        public static string OneWaypoint => De ? "1 Wegpunkt" : "1 waypoint";
        public static string Waypoints => De ? "{0} Wegpunkte" : "{0} waypoints";
        public static string DeleteTip => De ? "Ordner löschen (Wegpunkte bleiben)" : "Delete folder (waypoints stay)";
        public static string RenameTip => De ? "Ordner umbenennen" : "Rename folder";
        public static string EyeTip => De ? "Alle Wegpunkte im Ordner ein-/ausblenden" : "Show/hide all waypoints in the folder";
    }
}
