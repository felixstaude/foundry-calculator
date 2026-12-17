// Stand-ins with the same names and signatures as the game's types (Main.dll), only so the check build compiles
// without the game. Nothing here runs: the real mod build references the game's own Main.dll.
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

public class GameCamera
{
    public void OnGameInitializationDone() { }
}

public static class GlobalStateManager
{
    public static void addCursorRequirement() { }
    public static void removeCursorRequirement() { }
    public static bool IsInputFieldFocused() => false;
}
