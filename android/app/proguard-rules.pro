# Add project specific ProGuard rules here.
# You can control the set of applied configuration files using the
# proguardFiles setting in build.gradle.

# Capacitor 桥靠 @JavascriptInterface 注解暴露原生方法给 WebView，
# R8 会把"没被 Java 侧引用"的方法削掉，必须按注解保留。
# （capacitor-android AAR 自带 consumer 规则，这里是双保险。）
-keepclassmembers class * {
    @android.webkit.JavascriptInterface <methods>;
}
-keep class com.getcapacitor.** { *; }
-keepclasseswithmembernames class * {
    native <methods>;
}

# 崩溃栈里保留行号，定位用户反馈的问题用
-keepattributes SourceFile,LineNumberTable
