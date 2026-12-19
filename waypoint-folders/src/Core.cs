using System;
using System.Collections.Generic;
using System.Linq;
using System.Text;

namespace WaypointFolders
{
    /// <summary>One folder. ParentId null = top level.</summary>
    public sealed class Folder
    {
        public string Id;
        public string ParentId;
        public string Name;
        public bool Collapsed;
    }

    /// <summary>
    /// The folder tree of one world and which waypoint sits in which folder. Game-independent (tested in tests/).
    /// A waypoint is named by a key the game layer builds (its id, or its position). A waypoint without a folder, or
    /// whose folder no longer exists, is "without folder".
    /// </summary>
    public sealed class FolderTree
    {
        public const int MaxFolders = 500;
        public const int MaxNameLength = 60;

        /// <summary>All folders; the order among siblings is the order in this list.</summary>
        public readonly List<Folder> Folders = new List<Folder>();
        /// <summary>Waypoint key -> folder id.</summary>
        public readonly Dictionary<string, string> Assign = new Dictionary<string, string>(StringComparer.Ordinal);

        public Folder Get(string id) => id == null ? null : Folders.FirstOrDefault(f => f.Id == id);

        public IEnumerable<Folder> Children(string parentId) => Folders.Where(f => f.ParentId == parentId);

        /// <summary>The folder of a waypoint, null when it has none.</summary>
        public string FolderOf(string key) => key != null && Assign.TryGetValue(key, out string id) && Get(id) != null ? id : null;

        public static string CleanName(string name)
        {
            var sb = new StringBuilder();
            foreach (char c in name ?? "")
            {
                sb.Append(char.IsControl(c) ? ' ' : c);
            }
            string s = sb.ToString().Trim();
            return s.Length > MaxNameLength ? s.Substring(0, MaxNameLength) : s;
        }

        /// <summary>Adds a folder at the end of its parent's folders; returns its id, null when the limit is reached.</summary>
        public string Add(string name, string parentId)
        {
            if (Folders.Count >= MaxFolders)
            {
                return null;
            }
            int n = 1;
            foreach (Folder f in Folders)
            {
                if (f.Id.Length > 1 && f.Id[0] == 'f' && int.TryParse(f.Id.Substring(1), out int k) && k >= n)
                {
                    n = k + 1;
                }
            }
            string clean = CleanName(name);
            var folder = new Folder { Id = "f" + n, ParentId = Get(parentId) != null ? parentId : null, Name = clean.Length > 0 ? clean : "?" };
            Folders.Add(folder);
            return folder.Id;
        }

        public bool Rename(string id, string name)
        {
            Folder f = Get(id);
            string clean = CleanName(name);
            if (f == null || clean.Length == 0)
            {
                return false;
            }
            f.Name = clean;
            return true;
        }

        /// <summary>
        /// Deletes a folder. Its subfolders and waypoints move one level up (to its parent, or to top level / without
        /// folder), in its place, so nothing is lost.
        /// </summary>
        public void Delete(string id)
        {
            Folder f = Get(id);
            if (f == null)
            {
                return;
            }
            int at = Folders.IndexOf(f);
            Folders.RemoveAt(at);
            var children = Folders.Where(c => c.ParentId == id).ToList();
            foreach (Folder c in children)
            {
                c.ParentId = f.ParentId;
                Folders.Remove(c);
            }
            Folders.InsertRange(Math.Min(at, Folders.Count), children);
            foreach (string key in Assign.Where(kv => kv.Value == id).Select(kv => kv.Key).ToList())
            {
                if (f.ParentId != null)
                {
                    Assign[key] = f.ParentId;
                }
                else
                {
                    Assign.Remove(key);
                }
            }
        }

        /// <summary>Moves a folder one place up (-1) or down (+1) among its siblings.</summary>
        public bool MoveSibling(string id, int direction)
        {
            Folder f = Get(id);
            if (f == null || direction == 0)
            {
                return false;
            }
            List<Folder> siblings = Children(f.ParentId).ToList();
            int i = siblings.IndexOf(f);
            int j = i + Math.Sign(direction);
            if (j < 0 || j >= siblings.Count)
            {
                return false;
            }
            int a = Folders.IndexOf(f);
            int b = Folders.IndexOf(siblings[j]);
            Folders[a] = siblings[j];
            Folders[b] = f;
            return true;
        }

        /// <summary>True when folder id is target or lies inside target.</summary>
        public bool IsInside(string id, string target)
        {
            int guard = 0;
            for (Folder f = Get(id); f != null && guard++ <= Folders.Count; f = Get(f.ParentId))
            {
                if (f.Id == target)
                {
                    return true;
                }
            }
            return false;
        }

        /// <summary>Moves a folder into another folder (null = top level), at the end. Not into itself or below itself.</summary>
        public bool SetParent(string id, string parentId)
        {
            Folder f = Get(id);
            if (f == null || (parentId != null && (Get(parentId) == null || IsInside(parentId, id))))
            {
                return false;
            }
            f.ParentId = parentId;
            Folders.Remove(f);
            Folders.Add(f);
            return true;
        }

        /// <summary>Puts a waypoint into a folder (null = without folder).</summary>
        public void Put(string key, string folderId)
        {
            if (key == null)
            {
                return;
            }
            if (folderId == null || Get(folderId) == null)
            {
                Assign.Remove(key);
            }
            else
            {
                Assign[key] = folderId;
            }
        }

        /// <summary>The folder and every folder below it.</summary>
        public HashSet<string> Subtree(string id)
        {
            var set = new HashSet<string>(StringComparer.Ordinal);
            if (Get(id) == null)
            {
                return set;
            }
            set.Add(id);
            bool grew = true;
            while (grew)
            {
                grew = false;
                foreach (Folder f in Folders)
                {
                    if (f.ParentId != null && set.Contains(f.ParentId) && set.Add(f.Id))
                    {
                        grew = true;
                    }
                }
            }
            return set;
        }

        public int Depth(string id)
        {
            int d = 0;
            for (Folder f = Get(Get(id)?.ParentId); f != null && d <= Folders.Count; f = Get(f.ParentId))
            {
                d++;
            }
            return d;
        }

        /// <summary>All folders in display order (depth first), with their depth. byName: siblings sorted by name
        /// (numbers in names compare as numbers, so "2" comes before "10"), otherwise in list order.</summary>
        public List<(Folder folder, int depth)> Flatten(bool byName = false)
        {
            var list = new List<(Folder, int)>();
            var seen = new HashSet<string>(StringComparer.Ordinal);
            void Walk(string parent, int depth)
            {
                List<Folder> children = Children(parent).ToList();
                if (byName)
                {
                    children = children.OrderBy(f => f.Name, NaturalComparer.Instance).ThenBy(f => f.Id, StringComparer.Ordinal).ToList();
                }
                foreach (Folder f in children)
                {
                    if (seen.Add(f.Id))
                    {
                        list.Add((f, depth));
                        Walk(f.Id, depth + 1);
                    }
                }
            }
            Walk(null, 0);
            return list;
        }

        /// <summary>Drops waypoints that no longer exist from the folders. Returns true when something was dropped.</summary>
        public bool Prune(Func<string, bool> exists)
        {
            List<string> gone = Assign.Keys.Where(k => !exists(k)).ToList();
            foreach (string k in gone)
            {
                Assign.Remove(k);
            }
            return gone.Count > 0;
        }

        /// <summary>Folders whose parent is missing or that form a loop become top level (a hand-edited file).</summary>
        public void Repair()
        {
            var ids = new HashSet<string>(StringComparer.Ordinal);
            Folders.RemoveAll(f => string.IsNullOrEmpty(f.Id) || !ids.Add(f.Id));
            foreach (Folder f in Folders)
            {
                if (f.ParentId != null && (Get(f.ParentId) == null || IsInside(f.ParentId, f.Id)))
                {
                    f.ParentId = null;
                }
            }
            foreach (string key in Assign.Where(kv => Get(kv.Value) == null).Select(kv => kv.Key).ToList())
            {
                Assign.Remove(key);
            }
        }

        // ---------- File: one line per entry, tab separated ----------
        //   F <id> <parent or -> <collapsed 0/1> <name>
        //   W <waypoint key> <folder id>

        public const string Header = "# WaypointFolders 1";

        public string Write()
        {
            var sb = new StringBuilder();
            sb.Append(Header).Append('\n');
            foreach (Folder f in Folders)
            {
                sb.Append("F\t").Append(f.Id).Append('\t').Append(f.ParentId ?? "-").Append('\t').Append(f.Collapsed ? '1' : '0')
                    .Append('\t').Append(Escape(f.Name)).Append('\n');
            }
            foreach (KeyValuePair<string, string> kv in Assign.OrderBy(kv => kv.Key, StringComparer.Ordinal))
            {
                sb.Append("W\t").Append(Escape(kv.Key)).Append('\t').Append(kv.Value).Append('\n');
            }
            return sb.ToString();
        }

        public static FolderTree Parse(string text)
        {
            var tree = new FolderTree();
            foreach (string raw in (text ?? "").Split('\n'))
            {
                string line = raw.TrimEnd('\r');
                if (line.Length == 0 || line[0] == '#')
                {
                    continue;
                }
                string[] p = line.Split('\t');
                if (p[0] == "F" && p.Length >= 5 && tree.Folders.Count < MaxFolders)
                {
                    string name = CleanName(Unescape(p[4]));
                    tree.Folders.Add(new Folder { Id = p[1], ParentId = p[2] == "-" ? null : p[2], Collapsed = p[3] == "1", Name = name.Length > 0 ? name : "?" });
                }
                else if (p[0] == "W" && p.Length >= 3)
                {
                    tree.Assign[Unescape(p[1])] = p[2];
                }
            }
            tree.Repair();
            return tree;
        }

        private static string Escape(string s) => (s ?? "").Replace("\\", "\\\\").Replace("\t", "\\t").Replace("\n", "\\n").Replace("\r", "");

        private static string Unescape(string s)
        {
            var sb = new StringBuilder();
            for (int i = 0; i < s.Length; i++)
            {
                if (s[i] == '\\' && i + 1 < s.Length)
                {
                    char c = s[++i];
                    sb.Append(c == 't' ? '\t' : c == 'n' ? '\n' : c);
                }
                else
                {
                    sb.Append(s[i]);
                }
            }
            return sb.ToString();
        }
    }

    /// <summary>Compares names case-insensitively, runs of digits by their number ("Mine 2" before "Mine 10").</summary>
    public sealed class NaturalComparer : IComparer<string>
    {
        public static readonly NaturalComparer Instance = new NaturalComparer();

        public int Compare(string a, string b)
        {
            a = a ?? "";
            b = b ?? "";
            int i = 0, j = 0;
            while (i < a.Length && j < b.Length)
            {
                if (char.IsDigit(a[i]) && char.IsDigit(b[j]))
                {
                    int si = i, sj = j;
                    while (i < a.Length && char.IsDigit(a[i])) i++;
                    while (j < b.Length && char.IsDigit(b[j])) j++;
                    string na = a.Substring(si, i - si).TrimStart('0'), nb = b.Substring(sj, j - sj).TrimStart('0');
                    int c = na.Length != nb.Length ? na.Length.CompareTo(nb.Length) : string.CompareOrdinal(na, nb);
                    if (c != 0)
                    {
                        return c;
                    }
                }
                else
                {
                    int c = string.Compare(a[i].ToString(), b[j].ToString(), StringComparison.CurrentCultureIgnoreCase);
                    if (c != 0)
                    {
                        return c;
                    }
                    i++;
                    j++;
                }
            }
            return (a.Length - i).CompareTo(b.Length - j);
        }
    }

    public static class Visibility
    {
        public const int None = 0, All = 1, Mixed = 2, Empty = 3;

        /// <summary>Shown state of a group of waypoints: all visible, none, mixed, or empty group.</summary>
        public static int Of(IEnumerable<bool> visible)
        {
            bool any = false, anyOn = false, anyOff = false;
            foreach (bool v in visible)
            {
                any = true;
                if (v) anyOn = true; else anyOff = true;
            }
            return !any ? Empty : anyOn && anyOff ? Mixed : anyOn ? All : None;
        }
    }

    public static class WorldFile
    {
        /// <summary>File name for a world's folders: letters and digits kept, the rest as '_', plus a short hash so
        /// "a b" and "a_b" do not share a file.</summary>
        public static string Name(string world)
        {
            if (string.IsNullOrWhiteSpace(world))
            {
                return "folders-unknown-world.txt";
            }
            var sb = new StringBuilder();
            foreach (char c in world.Trim())
            {
                sb.Append(c < 128 && char.IsLetterOrDigit(c) || c == '-' ? c : '_');
                if (sb.Length >= 40)
                {
                    break;
                }
            }
            uint h = 2166136261;
            foreach (char c in world.Trim())
            {
                h = (h ^ c) * 16777619;
            }
            return $"folders-{sb}-{h:x8}.txt";
        }
    }
}
