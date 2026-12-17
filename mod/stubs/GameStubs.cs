// Stand-ins with the same names as the game's mod setting types (Main.dll, C3.ModKit). The mod names only these at
// compile time (everything else in the game by reflection), so a DLL built against them binds to the real types by
// name. Nothing here runs: in the game the real Main.dll is loaded.
namespace C3.ModKit
{
    public class ModSetting<T>
    {
        public T value;
        public static implicit operator ModSetting<T>(T v) => new ModSetting<T> { value = v };
    }

    [System.AttributeUsage(System.AttributeTargets.All)]
    public class ModSettingGroupAttribute : System.Attribute { }

    [System.AttributeUsage(System.AttributeTargets.All)]
    public class ModSettingTitleAttribute : System.Attribute
    {
        public ModSettingTitleAttribute(string title) { }
    }

    [System.AttributeUsage(System.AttributeTargets.All)]
    public class ModSettingDescriptionAttribute : System.Attribute
    {
        public ModSettingDescriptionAttribute(params string[] lines) { }
    }
}
