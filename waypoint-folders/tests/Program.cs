using System;
using System.Linq;
using WaypointFolders;

internal static class Program
{
    private static int failed;

    private static void Check(bool ok, string what)
    {
        Console.WriteLine((ok ? "ok   " : "FAIL ") + what);
        if (!ok)
        {
            failed++;
        }
    }

    private static string Order(FolderTree t) => string.Join(" ", t.Flatten().Select(x => new string('.', x.depth) + x.folder.Name));

    private static int Main()
    {
        var t = new FolderTree();
        string base1 = t.Add("Basis", null);
        string mines = t.Add("Minen", null);
        string iron = t.Add("Eisen", mines);
        string copper = t.Add("Kupfer", mines);
        Check(Order(t) == "Basis Minen .Eisen .Kupfer", "tree order: " + Order(t));
        Check(t.Get(iron).ParentId == mines && t.Depth(copper) == 1, "parent and depth");
        Check(t.Add("  \tTab\nName ", null) != null && t.Folders.Last().Name == "Tab Name", "names are cleaned: '" + t.Folders.Last().Name + "'");
        t.Delete(t.Folders.Last().Id);

        t.Put("wp:1", iron);
        t.Put("wp:2", copper);
        t.Put("wp:3", base1);
        Check(t.FolderOf("wp:1") == iron && t.FolderOf("wp:9") == null, "waypoint folders");
        Check(t.Subtree(mines).SetEquals(new[] { mines, iron, copper }), "subtree");

        Check(t.MoveSibling(copper, -1) && Order(t) == "Basis Minen .Kupfer .Eisen", "move sibling up: " + Order(t));
        Check(!t.MoveSibling(copper, -1), "first sibling cannot move up");
        Check(t.MoveSibling(base1, 1) && Order(t) == "Minen .Kupfer .Eisen Basis", "move top level down: " + Order(t));

        Check(!t.SetParent(mines, iron), "folder cannot move below itself");
        Check(t.SetParent(base1, mines) && Order(t) == "Minen .Kupfer .Eisen .Basis", "move folder into folder: " + Order(t));
        Check(t.SetParent(base1, null) && t.Get(base1).ParentId == null, "move folder to top level");

        string ore = t.Add("Erz", iron);
        t.Put("wp:4", ore);
        t.Delete(iron);
        Check(t.Get(iron) == null && t.Get(ore).ParentId == mines, "delete: subfolder moves up");
        Check(t.FolderOf("wp:1") == mines && t.FolderOf("wp:4") == ore, "delete: waypoints move to parent");
        t.Delete(mines);
        Check(t.FolderOf("wp:1") == null && t.FolderOf("wp:2") == copper, "delete top level: its waypoints without folder, subfolder keeps its own");
        Check(t.Get(ore).ParentId == null && t.Get(copper).ParentId == null, "delete top level: subfolders top level");

        Check(t.Rename(ore, "Erz Nord") && !t.Rename(ore, "   ") && t.Get(ore).Name == "Erz Nord", "rename");
        string fresh = t.Add("Neu", null);
        Check(!new[] { base1, mines, iron, copper, ore }.Contains(fresh) || t.Folders.Count(f => f.Id == fresh) == 1, "new ids unique");

        t.Get(copper).Collapsed = true;
        t.Put("name\twith tab\\", copper);
        t.Rename(base1, "Basis \\ Lager");
        string text = t.Write();
        FolderTree back = FolderTree.Parse(text);
        Check(back.Write() == text, "write/parse round trip");
        Check(back.Get(copper).Collapsed && back.FolderOf("name\twith tab\\") == copper && back.Get(base1).Name == "Basis \\ Lager", "round trip details");

        FolderTree broken = FolderTree.Parse("F\tf1\tf2\t0\tA\nF\tf2\tf1\t0\tB\nF\tf3\tf9\t0\tC\nF\tf3\t-\t0\tdup\nW\tx\tf7\nW\ty\tf3\n");
        Check(broken.Folders.Count == 3 && broken.Folders.All(f => f.ParentId == null || broken.Get(f.ParentId) != null), "repair: missing parents, duplicates");
        Check(broken.Flatten().Count == 3, "repair: loop broken, all folders shown");
        Check(broken.FolderOf("x") == null && broken.FolderOf("y") == "f3", "repair: unknown folder dropped");

        Check(Visibility.Of(new[] { true, true }) == Visibility.All, "visibility all");
        Check(Visibility.Of(new[] { false }) == Visibility.None, "visibility none");
        Check(Visibility.Of(new[] { true, false }) == Visibility.Mixed, "visibility mixed");
        Check(Visibility.Of(new bool[0]) == Visibility.Empty, "visibility empty");

        Check(WorldFile.Name("My World/../x") != WorldFile.Name("My World_.._x") && !WorldFile.Name("My World/../x").Contains("/"), "world file names");
        Check(WorldFile.Name(null) == "folders-unknown-world.txt", "unknown world");

        var n = new FolderTree();
        n.Add("Mine 10", null);
        n.Add("mine 2", null);
        n.Add("Basis", null);
        string sub = n.Add("b", n.Folders[0].Id);
        n.Add("A", n.Folders[0].Id);
        Check(string.Join(",", n.Flatten(true).Select(x => x.folder.Name)) == "Basis,mine 2,Mine 10,A,b", "sorted by name: " + string.Join(",", n.Flatten(true).Select(x => x.folder.Name)));
        n.Put("1", sub);
        n.Put("2", sub);
        Check(n.Prune(k => k == "1") && n.FolderOf("2") == null && n.FolderOf("1") == sub && !n.Prune(k => true), "prune missing waypoints");

        Console.WriteLine(failed == 0 ? "all tests passed" : failed + " failed");
        return failed == 0 ? 0 : 1;
    }
}
